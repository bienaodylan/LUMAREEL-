-- LUMAREEL CO. — interactive quizzes and server-validated challenge rewards
create table if not exists public.loyalty_challenges (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  conditions text not null default '',
  points integer not null default 50 check (points > 0),
  challenge_type text not null default 'task'
    check (challenge_type in ('task', 'quiz', 'poll', 'prediction', 'community')),
  quiz_questions jsonb not null default '[]'::jsonb,
  quiz_answer_key jsonb not null default '{}'::jsonb,
  passing_score integer not null default 70 check (passing_score between 1 and 100),
  validation_mode text not null default 'admin' check (validation_mode in ('automatic', 'admin')),
  status text not null default 'draft' check (status in ('draft', 'active', 'paused', 'ended')),
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint loyalty_challenges_quiz_payload_check check (
    challenge_type <> 'quiz' or
    (jsonb_typeof(quiz_questions) = 'array' and jsonb_array_length(quiz_questions) > 0
     and jsonb_typeof(quiz_answer_key) = 'object')
  )
);
create index if not exists loyalty_challenges_status_idx on public.loyalty_challenges(status, created_at desc);

create table if not exists public.loyalty_challenge_completions (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.loyalty_challenges(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'validated', 'rejected')),
  answers jsonb not null default '{}'::jsonb,
  score integer not null default 0 check (score between 0 and 100),
  points_awarded integer not null default 0 check (points_awarded >= 0),
  validated_by uuid references auth.users(id) on delete set null,
  validated_at timestamptz,
  created_at timestamptz not null default now(),
  unique(challenge_id, user_id)
);
create index if not exists loyalty_challenge_completions_user_idx on public.loyalty_challenge_completions(user_id, status, created_at desc);

alter table public.loyalty_challenges enable row level security;
alter table public.loyalty_challenge_completions enable row level security;
drop policy if exists loyalty_challenges_public_read on public.loyalty_challenges;
create policy loyalty_challenges_public_read on public.loyalty_challenges
  for select to anon, authenticated using (status in ('active', 'ended'));
drop policy if exists loyalty_challenges_admin_all on public.loyalty_challenges;
create policy loyalty_challenges_admin_all on public.loyalty_challenges
  for all to authenticated
  using ((select public.lumareel_current_admin_role()) = 'super_admin')
  with check ((select public.lumareel_current_admin_role()) = 'super_admin');
drop policy if exists loyalty_challenge_completions_self_read on public.loyalty_challenge_completions;
create policy loyalty_challenge_completions_self_read on public.loyalty_challenge_completions
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists loyalty_challenge_completions_admin_all on public.loyalty_challenge_completions;
create policy loyalty_challenge_completions_admin_all on public.loyalty_challenge_completions
  for all to authenticated
  using ((select public.lumareel_current_admin_role()) = 'super_admin')
  with check ((select public.lumareel_current_admin_role()) = 'super_admin');

grant select on public.loyalty_challenges to anon, authenticated;
grant select on public.loyalty_challenge_completions to authenticated;
revoke insert, update, delete on public.loyalty_challenges, public.loyalty_challenge_completions from anon, authenticated;

create or replace function private.submit_loyalty_quiz(p_challenge_id uuid, p_answers jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_challenge public.loyalty_challenges%rowtype;
  v_total integer;
  v_correct integer;
  v_score integer;
  v_points integer := 0;
  v_status text;
  v_completion public.loyalty_challenge_completions%rowtype;
begin
  if v_user_id is null then raise exception 'Authentification requise.'; end if;
  select * into v_challenge from public.loyalty_challenges
  where id = p_challenge_id and challenge_type = 'quiz' and status = 'active'
    and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now());
  if not found then raise exception 'Quiz indisponible ou terminé.'; end if;
  if jsonb_typeof(p_answers) <> 'object' then raise exception 'Réponses invalides.'; end if;
  select count(*) into v_total from jsonb_array_elements(v_challenge.quiz_questions);
  if v_total < 1 then raise exception 'Ce quiz ne contient aucune question.'; end if;
  select count(*) into v_correct from jsonb_array_elements(v_challenge.quiz_questions) q
    where p_answers ->> (q.value ->> 'id') = v_challenge.quiz_answer_key ->> (q.value ->> 'id');
  v_score := round((v_correct::numeric / v_total::numeric) * 100)::integer;
  v_status := case when v_score >= v_challenge.passing_score then 'validated' else 'rejected' end;
  v_points := case when v_status = 'validated' then v_challenge.points else 0 end;
  insert into public.loyalty_challenge_completions
    (challenge_id, user_id, status, answers, score, points_awarded, validated_at)
  values (v_challenge.id, v_user_id, v_status, p_answers, v_score, v_points,
    case when v_status = 'validated' then now() else null end)
  on conflict (challenge_id, user_id) do nothing returning * into v_completion;
  if not found then
    select * into v_completion from public.loyalty_challenge_completions
    where challenge_id = v_challenge.id and user_id = v_user_id;
    return jsonb_build_object('success', true, 'already_attempted', true,
      'status', v_completion.status, 'score', v_completion.score,
      'points_awarded', v_completion.points_awarded);
  end if;
  if v_points > 0 then
    insert into public.club_point_transactions(user_id, points, reason, source, reference_id)
    values (v_user_id, v_points, 'Quiz réussi : ' || v_challenge.title, 'challenge',
      'quiz:' || v_challenge.id::text || ':' || v_user_id::text);
  end if;
  return jsonb_build_object('success', true, 'already_attempted', false,
    'status', v_status, 'score', v_score, 'points_awarded', v_points,
    'passing_score', v_challenge.passing_score);
end;
$$;
revoke all on function private.submit_loyalty_quiz(uuid, jsonb) from public;
grant usage on schema private to authenticated;
grant execute on function private.submit_loyalty_quiz(uuid, jsonb) to authenticated;
