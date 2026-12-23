-- Friends, and finding musicians near you.
-- Run this once in the Supabase dashboard (SQL Editor -> New query -> paste -> Run),
-- after schema.sql, profile-images.sql and image-moderation.sql.

----------------------------------------------------------------------------
-- 1. Where each profile's city is, so people can be sorted by distance.
--    This is the centre of the city picked from the place list, never an address.
--    Profiles saved before this file was run have no coordinates until their
--    owner picks their city again; they are matched by region and country instead.
----------------------------------------------------------------------------
alter table public.profiles add column if not exists latitude double precision;
alter table public.profiles add column if not exists longitude double precision;

alter table public.profiles drop constraint if exists profiles_coordinates_check;
alter table public.profiles add constraint profiles_coordinates_check check (
  (latitude is null and longitude is null)
  or (latitude between -90 and 90 and longitude between -180 and 180)
);

----------------------------------------------------------------------------
-- 2. Friendships. A request is a 'pending' row; accepting it makes it 'accepted'.
--    Declining, cancelling and unfriending all delete the row.
----------------------------------------------------------------------------
create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null default auth.uid() references public.profiles on delete cascade,
  addressee_id uuid not null references public.profiles on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  check (requester_id <> addressee_id)
);
alter table public.friendships enable row level security;

-- One friendship per pair of people, whichever of them asked first.
create unique index if not exists friendships_one_per_pair
  on public.friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
create index if not exists friendships_addressee on public.friendships (addressee_id);
create index if not exists friendships_requester on public.friendships (requester_id);

-- Like most social sites, friend lists are visible to other members (so profiles can
-- show friends and mutual friends). Pending requests stay between the two people.
drop policy if exists "see own friendships" on public.friendships;
drop policy if exists "see friendships" on public.friendships;
create policy "see friendships" on public.friendships
  for select to authenticated
  using (auth.uid() in (requester_id, addressee_id) or status = 'accepted');

drop policy if exists "send requests" on public.friendships;
create policy "send requests" on public.friendships
  for insert to authenticated
  with check (requester_id = auth.uid() and status = 'pending' and responded_at is null);

-- Only the person who was asked can accept.
drop policy if exists "accept requests" on public.friendships;
create policy "accept requests" on public.friendships
  for update to authenticated
  using (addressee_id = auth.uid() and status = 'pending')
  with check (addressee_id = auth.uid() and status = 'accepted');

-- Either person can decline, cancel or unfriend.
drop policy if exists "end friendships" on public.friendships;
create policy "end friendships" on public.friendships
  for delete to authenticated
  using (auth.uid() in (requester_id, addressee_id));

-- Accepting can change the status and its time, nothing else.
revoke update on public.friendships from authenticated;
grant update (status, responded_at) on public.friendships to authenticated;

----------------------------------------------------------------------------
-- 3. Friends of a person, and how many friends you have in common with others.
----------------------------------------------------------------------------
create or replace function public.friend_ids(person uuid)
returns setof uuid
language sql
stable
security invoker
set search_path = ''
as $$
  select case when f.requester_id = person then f.addressee_id else f.requester_id end
  from public.friendships f
  where f.status = 'accepted' and person in (f.requester_id, f.addressee_id);
$$;

drop function if exists public.mutual_friend_counts(uuid[]);
create or replace function public.mutual_friend_counts(people uuid[])
returns table (id uuid, mutual_count integer)
language sql
stable
security invoker
set search_path = ''
as $$
  with mine as (select public.friend_ids(auth.uid()) as friend)
  select person, (
    select count(*)::integer from public.friend_ids(person) theirs
    where theirs in (select friend from mine)
  )
  from unnest(people) as person;
$$;

grant execute on function public.friend_ids(uuid) to authenticated;
grant execute on function public.mutual_friend_counts(uuid[]) to authenticated;

----------------------------------------------------------------------------
-- 4. Musicians you could add, closest first.
--    Among people the same distance away, those with more mutual friends come first.
--    Leaves out you and anyone you're already friends with or have a request with.
--    People whose distance can't be measured (no coordinates on either side) are
--    placed by how much of their location matches yours:
--    same city, then same region (e.g. Texas), then same country, then everyone else.
----------------------------------------------------------------------------
drop function if exists public.nearby_musicians(integer, integer);
create or replace function public.nearby_musicians(result_limit integer default 48, result_offset integer default 0)
returns table (
  id uuid,
  name text,
  area text,
  instruments text[],
  genres text[],
  looking_for text,
  clip_url text,
  avatar_url text,
  banner_url text,
  latitude double precision,
  longitude double precision,
  distance_km double precision,
  match text,
  mutual_count integer
)
language sql
stable
security invoker
set search_path = ''
as $$
  with me as (
    select
      p.latitude,
      p.longitude,
      lower(trim(p.area)) as place,
      -- "Houston, Texas, United States" -> "texas, united states"
      lower(trim(substring(p.area from ',\s*(.+)$'))) as region,
      -- "Houston, Texas, United States" -> "united states"
      lower(trim(substring(p.area from '([^,]+)$'))) as country
    from public.profiles p
    where p.id = auth.uid()
  ),
  my_friends as (select public.friend_ids(auth.uid()) as friend),
  candidates as (
    select
      p.*,
      (select count(*)::integer from public.friend_ids(p.id) theirs where theirs in (select friend from my_friends)) as mutual,
      case when me.latitude is not null and p.latitude is not null then
        6371 * 2 * asin(least(1, sqrt(
          power(sin(radians(p.latitude - me.latitude) / 2), 2)
          + cos(radians(me.latitude)) * cos(radians(p.latitude))
            * power(sin(radians(p.longitude - me.longitude) / 2), 2)
        )))
      end as km,
      case
        when me.place is null then null
        when lower(trim(p.area)) = me.place then 'city'
        when me.region is not null and lower(trim(p.area)) like '%, ' || me.region then 'region'
        when me.country is not null and lower(trim(p.area)) like '%, ' || me.country then 'country'
      end as text_match
    from public.profiles p
    left join me on true
    where p.id <> auth.uid()
      and not exists (
        select 1 from public.friendships f
        where (f.requester_id = auth.uid() and f.addressee_id = p.id)
           or (f.addressee_id = auth.uid() and f.requester_id = p.id)
      )
  )
  select
    c.id, c.name, c.area, c.instruments, c.genres, c.looking_for, c.clip_url,
    c.avatar_url, c.banner_url, c.latitude, c.longitude,
    c.km as distance_km,
    case when c.km is not null then 'distance' else c.text_match end as match,
    c.mutual as mutual_count
  from candidates c
  order by
    coalesce(
      c.km,
      -- Rough stand-ins so unmeasured people sit among measured ones sensibly.
      case c.text_match when 'city' then 0 when 'region' then 400 when 'country' then 1500 else 40000 end
    ),
    c.mutual desc,
    c.updated_at desc
  limit least(greatest(result_limit, 1), 100)
  offset greatest(result_offset, 0);
$$;

grant execute on function public.nearby_musicians(integer, integer) to authenticated;
