-- Non-destructive enhancements for Club, Communauté & Backstage workspace
-- Preserves all existing tables and data; adds optional editorial cover, album association, and inbox read/reply fields.

alter table public.club_backstage_collections
  add column if not exists cover_path text,
  add column if not exists album_ids uuid[] not null default '{}'::uuid[];

alter table public.club_moment_albums
  add column if not exists artist_name text,
  add column if not exists event_date text;

alter table public.club_suggestions
  add column if not exists is_read boolean not null default false,
  add column if not exists read_at timestamptz,
  add column if not exists is_flagged boolean not null default false,
  add column if not exists admin_replies jsonb not null default '[]'::jsonb;

-- Allow published collection covers in club-media to be signed/read publicly
drop policy if exists club_media_collection_covers_read on storage.objects;
create policy club_media_collection_covers_read on storage.objects
for select to anon, authenticated
using (
  bucket_id = 'club-media'
  and exists (
    select 1
    from public.club_backstage_collections c
    where c.cover_path = name
      and c.status = 'published'
  )
);
