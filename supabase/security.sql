-- Account security: two-step login that the database enforces, recovery codes, the list of
-- devices you're logged in on, a log of security changes, limits on rapid actions, blocked
-- scam links, reserved usernames, and who can send you friend requests.
-- Run this once in the Supabase dashboard (SQL Editor -> New query -> paste -> Run), after
-- every other file in this folder. It is safe to run again, and should be run again
-- whenever another file adds a table, so the new table is protected too.

----------------------------------------------------------------------------
-- 1. Which logins may use the site.
--    A login is refused when it was logged out from another device (its row in
--    auth.sessions is gone, though its access token would work for up to an hour more), or
--    when the member uses two-step login and this device hasn't given a code yet.
----------------------------------------------------------------------------
create or replace function public.session_problem()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when auth.uid() is null then null
    when auth.jwt() ->> 'session_id' is not null and not exists (
      select 1 from auth.sessions s
      where s.id = (auth.jwt() ->> 'session_id')::uuid and s.user_id = auth.uid()
    ) then 'session_ended'
    when coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' and exists (
      select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified'
    ) then 'mfa_required'
  end;
$$;

create or replace function public.session_allowed()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select public.session_problem() is null; $$;

-- Tables, live updates and uploads: on top of each table's own rules, the login must be allowed.
do $$
declare
  item record;
begin
  for item in
    select n.nspname, c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'r' and c.relrowsecurity
      and (n.nspname = 'public' or (n.nspname = 'storage' and c.relname = 'objects'))
  loop
    execute format('drop policy if exists "allowed logins only" on %I.%I', item.nspname, item.relname);
    execute format('create policy "allowed logins only" on %I.%I as restrictive for all to authenticated
      using ((select public.session_allowed())) with check ((select public.session_allowed()))', item.nspname, item.relname);
  end loop;
end;
$$;

-- Every API request, including database functions, which table rules don't cover.
create or replace function public.check_request()
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  problem text := public.session_problem();
begin
  if problem is null then return; end if;
  if problem = 'mfa_required' then
    -- The way in for someone who lost their authenticator app.
    if coalesce(current_setting('request.path', true), '') like '%/rpc/use_recovery_code' then return; end if;
    raise exception 'Enter your two-step login code to continue.' using errcode = 'PT403', hint = problem;
  end if;
  raise exception 'This device was logged out. Please sign in again.' using errcode = 'PT401', hint = problem;
end;
$$;

do $$
declare
  existing text;
begin
  select setting into existing
    from pg_db_role_setting s join pg_roles r on r.oid = s.setrole, unnest(s.setconfig) setting
    where r.rolname = 'authenticator' and setting like 'pgrst.db_pre_request=%' limit 1;
  if existing is not null and existing <> 'pgrst.db_pre_request=public.check_request' then
    raise exception 'This project already runs % before each request. Call public.check_request() from that function, then remove this block.', existing;
  end if;
end;
$$;
alter role authenticator set pgrst.db_pre_request = 'public.check_request';
notify pgrst, 'reload config';

----------------------------------------------------------------------------
-- 2. Security activity: a list only its owner can read, and nobody can edit.
----------------------------------------------------------------------------
create table if not exists public.security_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  kind text not null,
  detail text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists security_events_recent on public.security_events (user_id, created_at desc);
alter table public.security_events enable row level security;
revoke all on public.security_events from anon, authenticated;
grant select on public.security_events to authenticated;
drop policy if exists "see own security activity" on public.security_events;
create policy "see own security activity" on public.security_events
  for select to authenticated using (user_id = auth.uid());

-- Password and email changes, and the emails Supabase sends, however they were made.
-- A problem writing the log must never stop someone changing their password.
create or replace function public.log_account_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(new.encrypted_password, '') <> coalesce(old.encrypted_password, '') then
    insert into public.security_events (user_id, kind) values (new.id, 'password_changed');
  end if;
  if new.email is distinct from old.email then
    insert into public.security_events (user_id, kind, detail) values (new.id, 'email_changed', coalesce(new.email, ''));
  end if;
  if new.recovery_sent_at is not null and new.recovery_sent_at is distinct from old.recovery_sent_at then
    insert into public.security_events (user_id, kind) values (new.id, 'login_email_sent');
  end if;
  if new.email_change_sent_at is not null and new.email_change_sent_at is distinct from old.email_change_sent_at then
    insert into public.security_events (user_id, kind) values (new.id, 'email_change_email_sent');
  end if;
  return null;
exception when others then
  raise warning 'Could not log an account change: %', sqlerrm;
  return null;
end;
$$;
drop trigger if exists log_account_change on auth.users;
create trigger log_account_change after update on auth.users
  for each row execute function public.log_account_change();

----------------------------------------------------------------------------
-- 3. Recovery codes, for when someone loses their authenticator app. Only hashes are
--    stored. Using one turns two-step login off, so they can get in and set it up again.
----------------------------------------------------------------------------
create table if not exists public.recovery_codes (
  user_id uuid not null references auth.users on delete cascade,
  code_hash text not null,
  primary key (user_id, code_hash)
);
alter table public.recovery_codes enable row level security;
revoke all on public.recovery_codes from anon, authenticated;
-- No policies on purpose: only the functions below use it.

create or replace function public.hash_recovery_code(person uuid, code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(person::text || ':' || regexp_replace(lower(code), '[^a-z0-9]', '', 'g'), 'UTF8')), 'hex');
$$;

create or replace function public.log_two_step_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'verified' then
      insert into public.security_events (user_id, kind) values (old.user_id, 'two_step_off');
      if not exists (select 1 from auth.mfa_factors f where f.user_id = old.user_id and f.status = 'verified') then
        delete from public.recovery_codes where user_id = old.user_id;
      end if;
    end if;
  elsif new.status = 'verified' and old.status is distinct from new.status then
    insert into public.security_events (user_id, kind) values (new.user_id, 'two_step_on');
  end if;
  return null;
exception when others then
  raise warning 'Could not log a two-step login change: %', sqlerrm;
  return null;
end;
$$;
drop trigger if exists log_two_step_change on auth.mfa_factors;
create trigger log_two_step_change after update or delete on auth.mfa_factors
  for each row execute function public.log_two_step_change();

----------------------------------------------------------------------------
-- 4. Limits on rapid actions, to slow down spam and code guessing.
----------------------------------------------------------------------------
create table if not exists public.rate_limits (
  user_id uuid not null references auth.users on delete cascade,
  action text not null,
  window_start timestamptz not null default now(),
  used integer not null default 1,
  primary key (user_id, action)
);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;

-- Counts one action by the signed-in member. False once they're over the limit.
create or replace function public.within_limit(what text, most integer, seconds integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  total integer;
begin
  insert into public.rate_limits as r (user_id, action) values (auth.uid(), what)
  on conflict (user_id, action) do update set
    used = case when r.window_start < now() - make_interval(secs => seconds) then 1 else r.used + 1 end,
    window_start = case when r.window_start < now() - make_interval(secs => seconds) then now() else r.window_start end
  returning used into total;
  return total <= most;
end;
$$;

-- Trigger arguments: name, how many, in how many seconds, what to call it.
create or replace function public.limit_action()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and not public.within_limit(tg_argv[0], tg_argv[1]::integer, tg_argv[2]::integer) then
    raise exception 'You''re % too quickly. Please wait a little and try again.', tg_argv[3]
      using errcode = 'P0001', hint = 'rate_limited';
  end if;
  return new;
end;
$$;

drop trigger if exists limit_messages on public.messages;
create trigger limit_messages before insert on public.messages
  for each row when (new.kind = 'text' and new.sender_id = auth.uid()) execute function public.limit_action('message', '30', '60', 'sending messages');
drop trigger if exists limit_groups on public.conversations;
create trigger limit_groups before insert on public.conversations
  for each row when (new.kind = 'group') execute function public.limit_action('group', '10', '3600', 'starting groups');
drop trigger if exists limit_friend_requests on public.friendships;
create trigger limit_friend_requests before insert on public.friendships
  for each row execute function public.limit_action('friend_request', '40', '3600', 'sending friend requests');
drop trigger if exists limit_posts on public.posts;
create trigger limit_posts before insert on public.posts
  for each row execute function public.limit_action('post', '20', '3600', 'posting');
drop trigger if exists limit_comments on public.post_comments;
create trigger limit_comments before insert on public.post_comments
  for each row execute function public.limit_action('comment', '15', '60', 'commenting');
drop trigger if exists limit_likes on public.post_likes;
create trigger limit_likes before insert on public.post_likes
  for each row execute function public.limit_action('like', '60', '60', 'liking posts');
drop trigger if exists limit_profile_reports on public.profile_reports;
create trigger limit_profile_reports before insert on public.profile_reports
  for each row execute function public.limit_action('report', '20', '3600', 'sending reports');
drop trigger if exists limit_post_reports on public.post_reports;
create trigger limit_post_reports before insert on public.post_reports
  for each row execute function public.limit_action('report', '20', '3600', 'sending reports');
drop trigger if exists limit_calls on public.calls;
create trigger limit_calls before insert on public.calls
  for each row execute function public.limit_action('call', '20', '600', 'starting calls');

----------------------------------------------------------------------------
-- 5. Making and using recovery codes.
----------------------------------------------------------------------------
create or replace function public.make_recovery_codes()
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  codes text[];
begin
  if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
    raise exception 'Turn on two-step login first.' using errcode = 'P0001';
  end if;
  -- 12 random characters each, from the start of a random uuid.
  select array_agg(regexp_replace(left(replace(gen_random_uuid()::text, '-', ''), 12), '(.{4})(.{4})(.{4})', '\1-\2-\3'))
    into codes from generate_series(1, 10);
  delete from public.recovery_codes where user_id = auth.uid();
  insert into public.recovery_codes (user_id, code_hash)
    select auth.uid(), public.hash_recovery_code(auth.uid(), code) from unnest(codes) code;
  insert into public.security_events (user_id, kind) values (auth.uid(), 'recovery_codes_made');
  return codes;
end;
$$;

create or replace function public.recovery_codes_left()
returns integer
language sql
stable
security definer
set search_path = ''
as $$ select count(*)::integer from public.recovery_codes where user_id = auth.uid(); $$;

-- Answers 'ok', 'wrong' or 'too_many'. It doesn't raise an error for a wrong code,
-- because that would also undo counting the attempt.
create or replace function public.use_recovery_code(code text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or public.session_problem() is not distinct from 'session_ended' then
    raise exception 'Please sign in again.' using errcode = 'P0001';
  end if;
  if not public.within_limit('recovery_code', 5, 900) then return 'too_many'; end if;
  delete from public.recovery_codes r
    where r.user_id = auth.uid() and r.code_hash = public.hash_recovery_code(auth.uid(), code);
  if not found then return 'wrong'; end if;
  insert into public.security_events (user_id, kind) values (auth.uid(), 'recovery_code_used');
  delete from auth.mfa_factors f where f.user_id = auth.uid();
  delete from public.recovery_codes r where r.user_id = auth.uid();
  return 'ok';
end;
$$;

----------------------------------------------------------------------------
-- 6. Where you're logged in, and "was this you?" for new logins.
----------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.reviewed_logins') is null then
    create table public.reviewed_logins (
      session_id uuid primary key,
      user_id uuid not null references auth.users on delete cascade
    );
    alter table public.reviewed_logins enable row level security;
    -- Logins from before this file was run aren't news.
    insert into public.reviewed_logins (session_id, user_id) select s.id, s.user_id from auth.sessions s;
  end if;
end;
$$;
revoke all on public.reviewed_logins from anon, authenticated;

-- is_new: made after the login you're using now, and nobody has said it was them.
create or replace function public.my_sessions()
returns table (id uuid, created_at timestamptz, last_active_at timestamptz, user_agent text, ip text, is_current boolean, is_new boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.created_at,
    greatest(s.created_at, s.updated_at, s.refreshed_at at time zone 'utc'),
    s.user_agent, host(s.ip),
    s.id = me.id,
    s.created_at > me.created_at and not exists (select 1 from public.reviewed_logins r where r.session_id = s.id)
  from auth.sessions s
  join auth.sessions me on me.id = (auth.jwt() ->> 'session_id')::uuid and me.user_id = s.user_id
  where s.user_id = auth.uid() and (s.not_after is null or s.not_after > now())
  order by s.id = me.id desc, 3 desc
  limit 50;
$$;

-- "This was me." Only from a login that's older, so an intruder can't approve their own.
create or replace function public.approve_session(session uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.reviewed_logins (session_id, user_id)
  select s.id, s.user_id from public.my_sessions() mine join auth.sessions s on s.id = mine.id
  where s.id = session and mine.is_new
  on conflict do nothing;
$$;

create or replace function public.end_session(session uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from auth.sessions s
    where s.id = session and s.user_id = auth.uid() and s.id::text <> coalesce(auth.jwt() ->> 'session_id', '');
  if found then
    delete from public.reviewed_logins where session_id = session;
    insert into public.security_events (user_id, kind) values (auth.uid(), 'device_logged_out');
  end if;
end;
$$;

----------------------------------------------------------------------------
-- 7. Links that are never allowed, checked wherever members can write.
--    To block another: insert into public.blocked_domains (domain) values ('example.com');
----------------------------------------------------------------------------
create table if not exists public.blocked_domains (
  domain text primary key check (domain = lower(domain) and domain like '%.%')
);
alter table public.blocked_domains enable row level security;
revoke all on public.blocked_domains from anon, authenticated;
-- Services that secretly record the IP address of whoever opens a link.
insert into public.blocked_domains (domain) values
  ('grabify.link'), ('iplogger.org'), ('iplogger.com'), ('iplogger.ru'), ('2no.co'), ('yip.su')
on conflict do nothing;

create or replace function public.has_blocked_link(words text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from regexp_matches(lower(coalesce(words, '')), '(?:[a-z0-9-]+\.)+[a-z]{2,}', 'g') found
    join public.blocked_domains b on found[1] = b.domain or right(found[1], char_length(b.domain) + 1) = '.' || b.domain
  );
$$;

-- Trigger arguments: the columns to check.
create or replace function public.refuse_blocked_links()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  field text;
begin
  foreach field in array tg_argv loop
    if public.has_blocked_link(to_jsonb(new) ->> field) then
      raise exception 'That link isn''t allowed on Bandmates, because it''s used for scams or tracking.'
        using errcode = 'P0001', hint = 'blocked_link';
    end if;
  end loop;
  return new;
end;
$$;

drop trigger if exists refuse_blocked_links on public.messages;
create trigger refuse_blocked_links before insert on public.messages
  for each row when (new.kind = 'text' and new.sender_id = auth.uid()) execute function public.refuse_blocked_links('body');
drop trigger if exists refuse_blocked_links on public.friendships;
create trigger refuse_blocked_links before insert on public.friendships
  for each row execute function public.refuse_blocked_links('message');
drop trigger if exists refuse_blocked_links on public.post_comments;
create trigger refuse_blocked_links before insert on public.post_comments
  for each row execute function public.refuse_blocked_links('body');
drop trigger if exists refuse_blocked_links on public.posts;
create trigger refuse_blocked_links before insert or update of caption, audio_title on public.posts
  for each row execute function public.refuse_blocked_links('caption', 'audio_title');
drop trigger if exists refuse_blocked_links on public.profiles;
create trigger refuse_blocked_links before insert or update of clip_url, looking_for on public.profiles
  for each row execute function public.refuse_blocked_links('clip_url', 'looking_for');

----------------------------------------------------------------------------
-- 8. Impersonation: usernames that look like the Bandmates team, and a report reason.
--    Keep the list in step with isReservedUsername in lib/profiles.ts.
----------------------------------------------------------------------------
create or replace function public.refuse_reserved_username()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  plain text := translate(new.username, '01._', 'oi');
begin
  if tg_op = 'UPDATE' and new.username is not distinct from old.username then return new; end if;
  if not public.is_admin() and auth.uid() is not null
    and (plain like '%bandmates%' or plain ~ '^(the)?(admin|administrator|support|help|helpdesk|security|official|moderator|mod|staff|team|system|root)(team)?$') then
    raise exception 'That username is reserved. Try another one.' using errcode = 'P0001', hint = 'username_reserved';
  end if;
  return new;
end;
$$;
drop trigger if exists refuse_reserved_username on public.profiles;
create trigger refuse_reserved_username before insert or update on public.profiles
  for each row execute function public.refuse_reserved_username();

alter table public.profile_reports drop constraint if exists profile_reports_reason_check;
alter table public.profile_reports add constraint profile_reports_reason_check
  check (reason in ('inappropriate_photo', 'offensive_text', 'spam_or_fake', 'impersonation', 'other'));

----------------------------------------------------------------------------
-- 9. Who can send you friend requests (and so, message you).
----------------------------------------------------------------------------
alter table public.profiles add column if not exists friend_requests text not null default 'everyone';
alter table public.profiles drop constraint if exists profiles_friend_requests_check;
alter table public.profiles add constraint profiles_friend_requests_check
  check (friend_requests in ('everyone', 'friends_of_friends', 'nobody'));

create or replace function public.check_friend_request_allowed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  choice text := (select p.friend_requests from public.profiles p where p.id = new.addressee_id);
begin
  if choice = 'nobody' or (choice = 'friends_of_friends' and not exists (
    select 1 from public.friend_ids(new.addressee_id) theirs where theirs in (select public.friend_ids(new.requester_id))
  )) then
    raise exception 'This musician isn''t accepting friend requests from you right now.' using errcode = 'P0001', hint = 'requests_closed';
  end if;
  return new;
end;
$$;
drop trigger if exists check_friend_request_allowed on public.friendships;
create trigger check_friend_request_allowed before insert on public.friendships
  for each row execute function public.check_friend_request_allowed();

----------------------------------------------------------------------------
-- 10. Who can call what. Everything else is only used inside the database.
----------------------------------------------------------------------------
revoke execute on function public.within_limit(text, integer, integer) from public, anon, authenticated;
revoke execute on function public.hash_recovery_code(uuid, text) from public, anon, authenticated;
revoke execute on function public.has_blocked_link(text) from public, anon, authenticated;
revoke execute on function public.make_recovery_codes() from public, anon;
revoke execute on function public.recovery_codes_left() from public, anon;
revoke execute on function public.use_recovery_code(text) from public, anon;
revoke execute on function public.my_sessions() from public, anon;
revoke execute on function public.approve_session(uuid) from public, anon;
revoke execute on function public.end_session(uuid) from public, anon;
grant execute on function public.make_recovery_codes() to authenticated;
grant execute on function public.recovery_codes_left() to authenticated;
grant execute on function public.use_recovery_code(text) to authenticated;
grant execute on function public.my_sessions() to authenticated;
grant execute on function public.approve_session(uuid) to authenticated;
grant execute on function public.end_session(uuid) to authenticated;
-- Run before every request, whoever is asking.
grant execute on function public.session_problem() to anon, authenticated, service_role;
grant execute on function public.session_allowed() to anon, authenticated, service_role;
grant execute on function public.check_request() to anon, authenticated, service_role;

-- The tables made above need the login check too: only security_events can be read directly.
drop policy if exists "allowed logins only" on public.security_events;
create policy "allowed logins only" on public.security_events as restrictive for all to authenticated
  using ((select public.session_allowed())) with check ((select public.session_allowed()));
