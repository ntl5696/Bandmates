create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  area text not null,                       -- neighborhood only, never an address
  instruments text[] not null default '{}',
  genres text[] not null default '{}',
  looking_for text not null default '' check (char_length(looking_for) <= 500),
  clip_url text check (clip_url ~ '^https://'),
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
