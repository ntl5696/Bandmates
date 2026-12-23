-- Profile pictures and banners.
-- Run this once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- (New projects get the same thing from schema.sql.)

-- 1. Where each profile points to its pictures.
alter table public.profiles
  add column if not exists avatar_url text
    check (avatar_url ~ '^https://[^/]+/storage/v1/object/public/profile-images/'),
  add column if not exists banner_url text
    check (banner_url ~ '^https://[^/]+/storage/v1/object/public/profile-images/');

-- 2. A storage bucket for the images: 5 MB max, images only.
-- Public, so pictures load by URL without signing each request. File names are random.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('profile-images', 'profile-images', true, 5242880, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- 3. Each member can only add, see the listing of, or delete files in their own folder: <user id>/...
drop policy if exists "profile images: upload own" on storage.objects;
create policy "profile images: upload own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'profile-images' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "profile images: read own" on storage.objects;
create policy "profile images: read own" on storage.objects
  for select to authenticated
  using (bucket_id = 'profile-images' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "profile images: delete own" on storage.objects;
create policy "profile images: delete own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'profile-images' and (storage.foldername(name))[1] = auth.uid()::text);
