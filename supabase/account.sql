-- Usernames (with profile links like /musicians/maya.lopez), showing or hiding your
-- real name, and privacy settings.
-- Run this once in the Supabase dashboard (SQL Editor -> New query -> paste -> Run),
-- after friends.sql, posts.sql and map.sql. It is safe to run again.

----------------------------------------------------------------------------
-- 1. Usernames, like Instagram: 3-30 lowercase letters, numbers, periods and
--    underscores, unique, and no period at the start, at the end or twice in a row.
----------------------------------------------------------------------------
alter table public.profiles add column if not exists username text;

-- Give everyone who joined before usernames one made from their name, e.g. "Maya Lopez" -> "mayalopez".
-- They can change it on their profile.
do $$
declare
  person record;
  base text;
  candidate text;
  attempt integer;
begin
  for person in select id, name from public.profiles where username is null order by updated_at loop
    base := left(lower(regexp_replace(coalesce(person.name, ''), '[^a-zA-Z0-9]+', '', 'g')), 24);
    if char_length(base) < 3 then base := 'bandmate'; end if;
    candidate := base;
    attempt := 0;
    while exists (select 1 from public.profiles where username = candidate) loop
      attempt := attempt + 1;
      candidate := base || (floor(random() * 9000) + 1000)::integer::text;
      if attempt > 20 then candidate := base || replace(left(person.id::text, 8), '-', ''); end if;
    end loop;
    update public.profiles set username = candidate where id = person.id;
  end loop;
end;
$$;

alter table public.profiles alter column username set not null;
alter table public.profiles drop constraint if exists profiles_username_check;
alter table public.profiles add constraint profiles_username_check check (
  username ~ '^[a-z0-9._]{3,30}$' and username !~ '(^\.|\.$|\.\.)'
);
create unique index if not exists profiles_username_unique on public.profiles (username);

----------------------------------------------------------------------------
-- 2. Your real name, shown under your username only if you want.
--    When it's hidden, it isn't in your public profile at all: profiles.name is
--    left empty and the name is kept in profile_private, which only you can read,
--    so it's there when you turn it back on.
----------------------------------------------------------------------------
alter table public.profiles add column if not exists show_name boolean not null default true;

alter table public.profiles drop constraint if exists profiles_name_check;
alter table public.profiles add constraint profiles_name_check check (char_length(name) <= 60);
alter table public.profiles drop constraint if exists profiles_hidden_name_check;
alter table public.profiles add constraint profiles_hidden_name_check check (show_name or name = '');

create table if not exists public.profile_private (
  id uuid primary key default auth.uid() references public.profiles on delete cascade,
  full_name text not null default '' check (char_length(full_name) <= 60),
  updated_at timestamptz not null default now()
);
alter table public.profile_private enable row level security;

drop policy if exists "see own private details" on public.profile_private;
create policy "see own private details" on public.profile_private
  for select to authenticated using (id = auth.uid());
drop policy if exists "add own private details" on public.profile_private;
create policy "add own private details" on public.profile_private
  for insert to authenticated with check (id = auth.uid());
drop policy if exists "edit own private details" on public.profile_private;
create policy "edit own private details" on public.profile_private
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

insert into public.profile_private (id, full_name)
select id, name from public.profiles
on conflict (id) do nothing;

----------------------------------------------------------------------------
-- 3. Privacy settings.
--    private_account: only friends see your posts (and their likes and comments).
--    show_in_suggestions: whether you're suggested to people on the Friends page.
----------------------------------------------------------------------------
alter table public.profiles add column if not exists private_account boolean not null default false;
alter table public.profiles add column if not exists show_in_suggestions boolean not null default true;

-- Whether the signed-in member may see this person's posts.
create or replace function public.can_see_posts_of(author uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select author = auth.uid()
    or public.is_admin()
    or not coalesce((select p.private_account from public.profiles p where p.id = author), false)
    or exists (
      select 1 from public.friendships f
      where f.status = 'accepted'
        and ((f.requester_id = author and f.addressee_id = auth.uid())
          or (f.addressee_id = author and f.requester_id = auth.uid()))
    );
$$;
revoke execute on function public.can_see_posts_of(uuid) from public, anon;
grant execute on function public.can_see_posts_of(uuid) to authenticated;

drop policy if exists "members see posts" on public.posts;
create policy "members see posts" on public.posts
  for select to authenticated using (public.can_see_posts_of(author_id));

-- Likes and comments follow the post: if you can't see the post, you can't see or add them.
drop policy if exists "members see likes" on public.post_likes;
create policy "members see likes" on public.post_likes
  for select to authenticated using (exists (select 1 from public.posts p where p.id = post_id));
drop policy if exists "like as yourself" on public.post_likes;
create policy "like as yourself" on public.post_likes
  for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.posts p where p.id = post_id));

drop policy if exists "members see comments" on public.post_comments;
create policy "members see comments" on public.post_comments
  for select to authenticated using (exists (select 1 from public.posts p where p.id = post_id));
drop policy if exists "comment as yourself" on public.post_comments;
create policy "comment as yourself" on public.post_comments
  for insert to authenticated
  with check (author_id = auth.uid() and exists (select 1 from public.posts p where p.id = post_id));

-- How many posts someone has, even when their account is private (Instagram shows this too).
create or replace function public.post_count(author uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from public.posts where author_id = author;
$$;
revoke execute on function public.post_count(uuid) from public, anon;
grant execute on function public.post_count(uuid) to authenticated;

----------------------------------------------------------------------------
-- 4. Friend suggestions: now with usernames, leaving out people who turned suggestions off.
----------------------------------------------------------------------------
drop function if exists public.nearby_musicians(integer, integer);
create or replace function public.nearby_musicians(result_limit integer default 48, result_offset integer default 0)
returns table (
  id uuid,
  username text,
  name text,
  show_name boolean,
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
      lower(trim(substring(p.area from ',\s*(.+)$'))) as region,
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
      and p.show_in_suggestions
      and not exists (
        select 1 from public.friendships f
        where (f.requester_id = auth.uid() and f.addressee_id = p.id)
           or (f.addressee_id = auth.uid() and f.requester_id = p.id)
      )
  )
  select
    c.id, c.username, c.name, c.show_name, c.area, c.instruments, c.genres, c.looking_for, c.clip_url,
    c.avatar_url, c.banner_url, c.latitude, c.longitude,
    c.km as distance_km,
    case when c.km is not null then 'distance' else c.text_match end as match,
    c.mutual as mutual_count
  from candidates c
  order by
    coalesce(
      c.km,
      case c.text_match when 'city' then 0 when 'region' then 400 when 'country' then 1500 else 40000 end
    ),
    c.mutual desc,
    c.updated_at desc
  limit least(greatest(result_limit, 1), 100)
  offset greatest(result_offset, 0);
$$;
grant execute on function public.nearby_musicians(integer, integer) to authenticated;

----------------------------------------------------------------------------
-- 5. Changing usernames, like Instagram:
--    * You can change your username once every 14 days. The username you were
--      given automatically doesn't count, so the first change is always allowed.
--    * A username someone gives up is held for 14 days: nobody else can take it,
--      and links with the old username still lead to that person meanwhile.
----------------------------------------------------------------------------
alter table public.profiles add column if not exists username_changed_at timestamptz;

create table if not exists public.username_history (
  username text not null,
  user_id uuid not null references public.profiles on delete cascade,
  released_at timestamptz not null default now(),
  primary key (username, released_at)
);
alter table public.username_history enable row level security;
-- No policies on purpose: only the functions below read or write it, so nobody can
-- look up someone's old usernames.

create or replace function public.guard_username()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  next_change timestamptz;
begin
  if tg_op = 'INSERT' then
    new.username_changed_at := null;
  elsif new.username is not distinct from old.username then
    -- The date of the last change can't be edited directly.
    new.username_changed_at := old.username_changed_at;
    return new;
  else
    next_change := old.username_changed_at + interval '14 days';
    if next_change > now() then
      raise exception 'You can change your username again on %.', to_char(next_change, 'FMMonth FMDD, YYYY')
        using errcode = 'P0001', hint = 'username_cooldown';
    end if;
    new.username_changed_at := now();
    insert into public.username_history (username, user_id) values (old.username, old.id);
  end if;

  if exists (
    select 1 from public.username_history h
    where h.username = new.username and h.user_id <> new.id and h.released_at > now() - interval '14 days'
  ) then
    raise exception '@% was used by someone else recently. Try another username.', new.username
      using errcode = 'P0001', hint = 'username_held';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_username on public.profiles;
create trigger guard_username
  before insert or update on public.profiles
  for each row execute function public.guard_username();

-- The person a profile link points to: their current username, or one they gave up in the last 14 days.
create or replace function public.resolve_username(handle text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.id from public.profiles p where p.username = lower(handle)),
    (select h.user_id from public.username_history h
      where h.username = lower(handle) and h.released_at > now() - interval '14 days'
      order by h.released_at desc limit 1)
  );
$$;

-- Whether the signed-in member could take this username.
create or replace function public.username_available(handle text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (select 1 from public.profiles p where p.username = lower(handle) and p.id <> auth.uid())
    and not exists (
      select 1 from public.username_history h
      where h.username = lower(handle) and h.user_id <> auth.uid() and h.released_at > now() - interval '14 days'
    );
$$;

revoke execute on function public.resolve_username(text) from public, anon;
revoke execute on function public.username_available(text) from public, anon;
grant execute on function public.resolve_username(text) to authenticated;
grant execute on function public.username_available(text) to authenticated;
