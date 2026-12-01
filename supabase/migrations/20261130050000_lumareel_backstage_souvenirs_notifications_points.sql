-- Additive migration for LUMAREEL CO.:
-- 1. Backstage video display order, visibility & dedicated photo galleries (reusable media associations)
-- 2. Souvenirs relational entities: Artists, Venues, Concert-Artist M:N links
-- 3. In-app member notifications, per-section read markers (novelty badges), and admin broadcast settings
-- Zero destructive changes: preserves 100% of existing Gift Points balances, referrals, events, orders, tickets, and media.

-- 1) Backstage videos enhancements & photo galleries
alter table if exists public.club_backstage_media
  add column if not exists sort_order integer not null default 0,
  add column if not exists visibility text not null default 'public',
  add column if not exists gallery_cover_path text;

do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'club_backstage_media') then
    alter table public.club_backstage_media drop constraint if exists club_backstage_media_visibility_check;
    alter table public.club_backstage_media
      add constraint club_backstage_media_visibility_check
      check (visibility in ('public', 'members', 'card'));
  end if;
end $$;

create table if not exists public.club_backstage_gallery_photos (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references public.club_backstage_media(id) on delete cascade,
  storage_path text,
  media_url text,
  caption text not null default '',
  sort_order integer not null default 0,
  is_cover boolean not null default false,
  created_at timestamptz not null default now(),
  constraint club_backstage_gallery_source_check check (storage_path is not null or media_url is not null)
);

create index if not exists club_backstage_gallery_video_idx
  on public.club_backstage_gallery_photos(video_id, sort_order, created_at);

-- 2) Souvenirs relational entities: Artists & Venues (no unnecessary duplication)
create table if not exists public.souvenir_artists (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  bio text not null default '',
  cover_path text,
  cover_url text,
  status text not null default 'published' check (status in ('draft', 'published', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.souvenir_venues (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  location text not null default '',
  description text not null default '',
  cover_path text,
  cover_url text,
  status text not null default 'published' check (status in ('draft', 'published', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table if exists public.club_moment_albums
  add column if not exists venue_id uuid references public.souvenir_venues(id) on delete set null,
  add column if not exists venue_name text,
  add column if not exists location text,
  add column if not exists artist_names text[] not null default '{}',
  add column if not exists published_at timestamptz;

create table if not exists public.souvenir_album_artists (
  album_id uuid not null references public.club_moment_albums(id) on delete cascade,
  artist_id uuid not null references public.souvenir_artists(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (album_id, artist_id)
);

create index if not exists souvenir_album_artists_artist_idx
  on public.souvenir_album_artists(artist_id);

-- 3) In-app member notifications, section read state (novelty badges), and admin notification rules
create table if not exists public.member_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  user_email text not null,
  type text not null default 'system',
  title text not null,
  body text not null default '',
  link_page text,
  link_params jsonb not null default '{}'::jsonb,
  dedup_key text,
  is_read boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists member_notifications_email_created_idx
  on public.member_notifications(lower(user_email), created_at desc);

create unique index if not exists member_notifications_dedup_idx
  on public.member_notifications(lower(user_email), dedup_key)
  where dedup_key is not null;

create table if not exists public.member_section_reads (
  user_email text not null,
  section_key text not null check (section_key in ('challenges', 'surprises', 'flash_sales', 'backstage', 'souvenirs')),
  last_seen_at timestamptz not null default now(),
  primary key (user_email, section_key)
);

create table if not exists public.notification_broadcast_settings (
  event_key text primary key check (event_key in ('surprise', 'flash_sale', 'challenge', 'backstage_video', 'souvenirs_album', 'manual_gift_points')),
  enabled boolean not null default true,
  default_title text not null default '',
  default_message text not null default '',
  destination_page text not null default 'home',
  channel text not null default 'in_app' check (channel in ('in_app')),
  updated_at timestamptz not null default now()
);

insert into public.notification_broadcast_settings(event_key, enabled, default_title, default_message, destination_page, channel)
values
  ('surprise', true, 'Nouvelle surprise LUMAREEL', 'Une nouvelle surprise est disponible dans votre espace Gift Points.', 'rewards', 'in_app'),
  ('flash_sale', true, 'Nouvelle vente flash LUMAREEL', 'Une offre temporaire vient d’ouvrir dans Ventes flash.', 'flash_drops', 'in_app'),
  ('challenge', true, 'Nouveau défi Gift Points', 'Un nouveau défi est disponible pour accumuler des Gift Points.', 'rewards', 'in_app'),
  ('backstage_video', true, 'Nouvelle vidéo Backstage', 'Une nouvelle vidéo vient d’être publiée dans Backstage.', 'backstage', 'in_app'),
  ('souvenirs_album', false, 'Nouveaux Souvenirs disponibles', 'De nouvelles photographies officielles sont disponibles dans Souvenirs.', 'memories', 'in_app'),
  ('manual_gift_points', true, 'Gift Points reçus', 'Vous avez reçu des Gift Points de la part de LUMAREEL.', 'rewards', 'in_app')
on conflict (event_key) do nothing;

-- 4) Row Level Security
alter table public.club_backstage_gallery_photos enable row level security;
alter table public.souvenir_artists enable row level security;
alter table public.souvenir_venues enable row level security;
alter table public.souvenir_album_artists enable row level security;
alter table public.member_notifications enable row level security;
alter table public.member_section_reads enable row level security;
alter table public.notification_broadcast_settings enable row level security;

-- Backstage gallery photos: public read only when parent video is published
drop policy if exists backstage_gallery_public_read on public.club_backstage_gallery_photos;
create policy backstage_gallery_public_read on public.club_backstage_gallery_photos
  for select to anon, authenticated
  using (
    exists (
      select 1 from public.club_backstage_media m
      where m.id = club_backstage_gallery_photos.video_id and m.status = 'published'
    )
  );

drop policy if exists backstage_gallery_admin_all on public.club_backstage_gallery_photos;
create policy backstage_gallery_admin_all on public.club_backstage_gallery_photos
  for all to authenticated
  using ((select public.lumareel_current_admin_role()) = 'super_admin')
  with check ((select public.lumareel_current_admin_role()) = 'super_admin');

-- Souvenir artists & venues: public read published, admin full
drop policy if exists souvenir_artists_public_read on public.souvenir_artists;
create policy souvenir_artists_public_read on public.souvenir_artists
  for select to anon, authenticated
  using (status = 'published');

drop policy if exists souvenir_artists_admin_all on public.souvenir_artists;
create policy souvenir_artists_admin_all on public.souvenir_artists
  for all to authenticated
  using ((select public.lumareel_current_admin_role()) = 'super_admin')
  with check ((select public.lumareel_current_admin_role()) = 'super_admin');

drop policy if exists souvenir_venues_public_read on public.souvenir_venues;
create policy souvenir_venues_public_read on public.souvenir_venues
  for select to anon, authenticated
  using (status = 'published');

drop policy if exists souvenir_venues_admin_all on public.souvenir_venues;
create policy souvenir_venues_admin_all on public.souvenir_venues
  for all to authenticated
  using ((select public.lumareel_current_admin_role()) = 'super_admin')
  with check ((select public.lumareel_current_admin_role()) = 'super_admin');

drop policy if exists souvenir_album_artists_public_read on public.souvenir_album_artists;
create policy souvenir_album_artists_public_read on public.souvenir_album_artists
  for select to anon, authenticated
  using (true);

drop policy if exists souvenir_album_artists_admin_all on public.souvenir_album_artists;
create policy souvenir_album_artists_admin_all on public.souvenir_album_artists
  for all to authenticated
  using ((select public.lumareel_current_admin_role()) = 'super_admin')
  with check ((select public.lumareel_current_admin_role()) = 'super_admin');

-- Notifications: users read & mark read only their own notifications; super_admin full
drop policy if exists member_notifications_self_read on public.member_notifications;
create policy member_notifications_self_read on public.member_notifications
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or lower(user_email) = lower(coalesce((select auth.jwt()) ->> 'email', ''))
  );

drop policy if exists member_notifications_self_update on public.member_notifications;
create policy member_notifications_self_update on public.member_notifications
  for update to authenticated
  using (
    user_id = (select auth.uid())
    or lower(user_email) = lower(coalesce((select auth.jwt()) ->> 'email', ''))
  )
  with check (
    user_id = (select auth.uid())
    or lower(user_email) = lower(coalesce((select auth.jwt()) ->> 'email', ''))
  );

drop policy if exists member_notifications_admin_all on public.member_notifications;
create policy member_notifications_admin_all on public.member_notifications
  for all to authenticated
  using ((select public.lumareel_current_admin_role()) = 'super_admin')
  with check ((select public.lumareel_current_admin_role()) = 'super_admin');

-- Section read markers
drop policy if exists member_section_reads_self on public.member_section_reads;
create policy member_section_reads_self on public.member_section_reads
  for all to authenticated
  using (lower(user_email) = lower(coalesce((select auth.jwt()) ->> 'email', '')))
  with check (lower(user_email) = lower(coalesce((select auth.jwt()) ->> 'email', '')));

-- Broadcast settings: super_admin only
drop policy if exists notification_broadcast_settings_admin on public.notification_broadcast_settings;
create policy notification_broadcast_settings_admin on public.notification_broadcast_settings
  for all to authenticated
  using ((select public.lumareel_current_admin_role()) = 'super_admin')
  with check ((select public.lumareel_current_admin_role()) = 'super_admin');
