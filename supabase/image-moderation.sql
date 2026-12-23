-- Picture checking and profile reports.
-- Run this once in the Supabase dashboard (SQL Editor -> New query -> paste -> Run),
-- after schema.sql and profile-images.sql.

----------------------------------------------------------------------------
-- 1. Private holding area for uploads.
--    <user id>/pending/...   pictures waiting for the moderate-image function
--    <user id>/...-original  full photos kept for "Adjust" (only the owner can see them)
----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('profile-uploads', 'profile-uploads', false, 10485760, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "profile uploads: upload own" on storage.objects;
create policy "profile uploads: upload own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'profile-uploads' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "profile uploads: read own" on storage.objects;
create policy "profile uploads: read own" on storage.objects
  for select to authenticated
  using (bucket_id = 'profile-uploads' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "profile uploads: delete own" on storage.objects;
create policy "profile uploads: delete own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'profile-uploads' and (storage.foldername(name))[1] = auth.uid()::text);

----------------------------------------------------------------------------
-- 2. Only the moderate-image function may add pictures to the public bucket.
--    (It uses the service role, which isn't limited by these policies.)
----------------------------------------------------------------------------
drop policy if exists "profile images: upload own" on storage.objects;

----------------------------------------------------------------------------
-- 3. A profile can only use pictures from its own folder in the public bucket,
--    so nobody can point at a picture that skipped the check.
----------------------------------------------------------------------------
alter table public.profiles drop constraint if exists profiles_avatar_url_check;
alter table public.profiles drop constraint if exists profiles_banner_url_check;
alter table public.profiles add constraint profiles_avatar_url_check
  check (avatar_url ~ ('^https://[^/]+/storage/v1/object/public/profile-images/' || id::text || '/'));
alter table public.profiles add constraint profiles_banner_url_check
  check (banner_url ~ ('^https://[^/]+/storage/v1/object/public/profile-images/' || id::text || '/'));

----------------------------------------------------------------------------
-- 4. Admins: people who can review reports.
--    Add yourself after running this file (find your user id under Authentication -> Users):
--      insert into public.admins (user_id) values ('your-user-id');
----------------------------------------------------------------------------
create table if not exists public.admins (
  user_id uuid primary key references auth.users on delete cascade
);
alter table public.admins enable row level security;

drop policy if exists "see own admin status" on public.admins;
create policy "see own admin status" on public.admins
  for select to authenticated using (user_id = auth.uid());

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

-- Admins can clear another member's pictures and delete the files.
drop policy if exists "admins can edit" on public.profiles;
create policy "admins can edit" on public.profiles
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "profile images: admins delete" on storage.objects;
create policy "profile images: admins delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'profile-images' and public.is_admin());

----------------------------------------------------------------------------
-- 5. Reports from members.
----------------------------------------------------------------------------
create table if not exists public.profile_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null default auth.uid() references auth.users on delete cascade,
  profile_id uuid not null references public.profiles on delete cascade,
  reason text not null check (reason in ('inappropriate_photo', 'offensive_text', 'spam_or_fake', 'other')),
  details text not null default '' check (char_length(details) <= 500),
  status text not null default 'open' check (status in ('open', 'dismissed', 'actioned')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  check (reporter_id <> profile_id)
);
alter table public.profile_reports enable row level security;

-- One open report per member per profile, so reports can't be spammed.
create unique index if not exists profile_reports_one_open
  on public.profile_reports (reporter_id, profile_id) where status = 'open';

drop policy if exists "members can report" on public.profile_reports;
create policy "members can report" on public.profile_reports
  for insert to authenticated
  with check (reporter_id = auth.uid() and status = 'open');

drop policy if exists "admins can read reports" on public.profile_reports;
create policy "admins can read reports" on public.profile_reports
  for select to authenticated using (public.is_admin());

drop policy if exists "admins can review reports" on public.profile_reports;
create policy "admins can review reports" on public.profile_reports
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
