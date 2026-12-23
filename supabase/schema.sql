create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  area text not null,                       -- city, region, or country; never an address
  instruments text[] not null default '{}',
  genres text[] not null default '{}',
  looking_for text not null default '' check (char_length(looking_for) <= 500),
  clip_url text check (clip_url ~ '^https://'),
  avatar_url text check (avatar_url ~ '^https://[^/]+/storage/v1/object/public/profile-images/'),
  banner_url text check (banner_url ~ '^https://[^/]+/storage/v1/object/public/profile-images/'),
  is_adult boolean not null check (is_adult),
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;

create policy "members can browse" on public.profiles
  for select to authenticated using (true);
create policy "create own" on public.profiles
  for insert to authenticated with check (auth.uid() = id);
create policy "edit own" on public.profiles
  for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);
create policy "delete own" on public.profiles
  for delete to authenticated using (auth.uid() = id);

-- Profile pictures and banners: the storage bucket and its policies are in profile-images.sql.
-- Run that file too.
