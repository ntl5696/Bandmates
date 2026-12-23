-- The musicians map on the Discover page.
-- Run this once in the Supabase dashboard (SQL Editor -> New query -> paste -> Run),
-- after friends.sql. It is safe to run again.
--
-- Privacy:
--   * Nobody is on the map unless they turn it on in their profile (off by default).
--   * The map only knows the city each person picked from the place list. The point
--     is the centre of that city, never an address, and the app never asks for GPS.
--   * As a backstop, coordinates are stored rounded to 2 decimal places (about 1 km),
--     even if someone sends more precise numbers straight to the API.

alter table public.profiles add column if not exists show_on_map boolean not null default false;

create or replace function public.round_profile_coordinates()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.latitude is not null then
    new.latitude := round(new.latitude::numeric, 2)::double precision;
  end if;
  if new.longitude is not null then
    new.longitude := round(new.longitude::numeric, 2)::double precision;
  end if;
  return new;
end;
$$;

drop trigger if exists round_profile_coordinates on public.profiles;
create trigger round_profile_coordinates
  before insert or update on public.profiles
  for each row execute function public.round_profile_coordinates();

-- Round the coordinates already saved.
update public.profiles
set latitude = round(latitude::numeric, 2)::double precision,
    longitude = round(longitude::numeric, 2)::double precision
where latitude is not null
  and (latitude <> round(latitude::numeric, 2)::double precision
    or longitude <> round(longitude::numeric, 2)::double precision);

-- The map loads everyone who turned it on.
create index if not exists profiles_on_map on public.profiles (id) where show_on_map;
