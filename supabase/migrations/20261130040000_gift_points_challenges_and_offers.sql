-- ============================================================================
-- LUMAREEL CO. — GIFT POINTS & PARRAINAGE RESTRUCTURATION (ADDITIVE MIGRATION)
-- Non-destructive: preserves all existing club_point_transactions, club_referrals,
-- club_member_profiles, loyalty_rules and club_offers data.
-- ============================================================================

-- 1. Extend club_offers (already stores 'surprise' and 'flash' items)
alter table public.club_offers
  add column if not exists availability_label text not null default '',
  add column if not exists cover_url text,
  add column if not exists event_id text references public.events(id) on delete set null;

-- 2. Allow 'verifying' status on club_referrals without touching existing rows
do $$
begin
  if exists (
    select 1
    from pg_constraint
    where conname = 'club_referrals_status_check'
      and conrelid = 'public.club_referrals'::regclass
  ) then
    alter table public.club_referrals drop constraint club_referrals_status_check;
  end if;
exception
  when undefined_table then null;
end $$;

do $$
begin
  if exists (
    select 1
    from information_schema.tables
    where table_schema = 'public' and table_name = 'club_referrals'
  ) then
    alter table public.club_referrals
      add constraint club_referrals_status_check
      check (status in ('pending', 'verifying', 'validated', 'rejected'));
  end if;
exception
  when duplicate_object then null;
end $$;

-- 3. Challenges (Défis) configured by Administration
create table if not exists public.loyalty_challenges (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  conditions text not null default '',
  points integer not null check (points > 0),
  rule_key text references public.loyalty_rules(key) on delete set null,
  validation_mode text not null default 'admin' check (validation_mode in ('automatic', 'admin')),
  status text not null default 'draft' check (status in ('draft', 'active', 'paused', 'ended')),
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists loyalty_challenges_status_idx
  on public.loyalty_challenges(status, created_at desc);

-- 4. Server-validated Challenge Completions (never user-writable)
create table if not exists public.loyalty_challenge_completions (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.loyalty_challenges(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'validated', 'rejected')),
  points_awarded integer not null default 0 check (points_awarded >= 0),
  validated_by uuid references auth.users(id) on delete set null,
  validated_at timestamptz,
  created_at timestamptz not null default now(),
  unique(challenge_id, user_id)
);

create index if not exists loyalty_challenge_completions_user_idx
  on public.loyalty_challenge_completions(user_id, status, created_at desc);

-- 5. Strict RLS Policies (users cannot tamper with challenges or point balances)
alter table public.loyalty_challenges enable row level security;
alter table public.loyalty_challenge_completions enable row level security;

drop policy if exists loyalty_challenges_public_read on public.loyalty_challenges;
create policy loyalty_challenges_public_read
  on public.loyalty_challenges
  for select
  to anon, authenticated
  using (status in ('active', 'ended'));

drop policy if exists loyalty_challenges_admin_all on public.loyalty_challenges;
create policy loyalty_challenges_admin_all
  on public.loyalty_challenges
  for all
  to authenticated
  using ((select public.lumareel_current_admin_role()) = 'super_admin')
  with check ((select public.lumareel_current_admin_role()) = 'super_admin');

drop policy if exists loyalty_challenge_completions_self_read on public.loyalty_challenge_completions;
create policy loyalty_challenge_completions_self_read
  on public.loyalty_challenge_completions
  for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists loyalty_challenge_completions_admin_all on public.loyalty_challenge_completions;
create policy loyalty_challenge_completions_admin_all
  on public.loyalty_challenge_completions
  for all
  to authenticated
  using ((select public.lumareel_current_admin_role()) = 'super_admin')
  with check ((select public.lumareel_current_admin_role()) = 'super_admin');

grant select on public.loyalty_challenges to anon, authenticated;
grant select on public.loyalty_challenge_completions to authenticated;
grant insert, update, delete on public.loyalty_challenges, public.loyalty_challenge_completions to authenticated;
