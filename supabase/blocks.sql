-- Blocking other members. Once either of two people blocks the other, neither can find or
-- contact the other: profiles, posts, likes, comments, friend lists, suggestions, the map,
-- one-to-one chats, group messages and calls.
-- Run this once in the Supabase dashboard (SQL Editor -> New query -> paste -> Run), after
-- security.sql. It is safe to run again, and must be run again after calls.sql, because
-- both define active_calls and this file has the newer one.

----------------------------------------------------------------------------
-- 1. Who has blocked whom. You can only see your own list, so nobody is told they're blocked.
--    It points to the account, not the profile: deleting and remaking a profile doesn't undo it.
----------------------------------------------------------------------------
create table if not exists public.blocks (
  blocker_id uuid not null references auth.users on delete cascade,
  blocked_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index if not exists blocks_blocked on public.blocks (blocked_id);
alter table public.blocks enable row level security;
revoke all on public.blocks from anon, authenticated;
grant select on public.blocks to authenticated;
drop policy if exists "see own blocks" on public.blocks;
create policy "see own blocks" on public.blocks for select to authenticated using (blocker_id = auth.uid());
drop policy if exists "allowed logins only" on public.blocks;
create policy "allowed logins only" on public.blocks as restrictive for all to authenticated
  using ((select public.session_allowed())) with check ((select public.session_allowed()));

----------------------------------------------------------------------------
-- 2. Helpers for the rules below. They're in a schema the API doesn't offer, so nobody can
--    call them to find out who blocked them.
----------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- Everyone the signed-in member shouldn't see. Admins still see members who blocked them,
-- so blocking an admin isn't a way to avoid being reviewed.
create or replace function private.hidden_people()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select b.blocked_id from public.blocks b where b.blocker_id = auth.uid()
  union
  select b.blocker_id from public.blocks b where b.blocked_id = auth.uid() and not public.is_admin();
$$;

-- One-to-one chats with those people. They come back, with their messages, after unblocking.
create or replace function private.hidden_chats()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.id from public.conversations c
  join public.conversation_members mine on mine.conversation_id = c.id and mine.user_id = auth.uid()
  join public.conversation_members other on other.conversation_id = c.id
  where c.kind = 'direct' and other.user_id in (select private.hidden_people());
$$;

create or replace function private.blocked_between(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.blocks x
    where (x.blocker_id = a and x.blocked_id = b) or (x.blocker_id = b and x.blocked_id = a)
  );
$$;

revoke execute on function private.hidden_people() from public;
revoke execute on function private.hidden_chats() from public;
revoke execute on function private.blocked_between(uuid, uuid) from public;
grant execute on function private.hidden_people() to authenticated;
grant execute on function private.hidden_chats() to authenticated;

----------------------------------------------------------------------------
-- 3. What a block hides, on top of each table's own rules. Live updates follow these too.
----------------------------------------------------------------------------
drop policy if exists "hide blocked people" on public.profiles;
create policy "hide blocked people" on public.profiles as restrictive for select to authenticated
  using (id not in (select private.hidden_people()));
drop policy if exists "hide blocked people" on public.friendships;
create policy "hide blocked people" on public.friendships as restrictive for select to authenticated
  using (requester_id not in (select private.hidden_people()) and addressee_id not in (select private.hidden_people()));
drop policy if exists "hide blocked people" on public.posts;
create policy "hide blocked people" on public.posts as restrictive for select to authenticated
  using (author_id not in (select private.hidden_people()));
drop policy if exists "hide blocked people" on public.post_likes;
create policy "hide blocked people" on public.post_likes as restrictive for select to authenticated
  using (user_id not in (select private.hidden_people()));
drop policy if exists "hide blocked people" on public.post_comments;
create policy "hide blocked people" on public.post_comments as restrictive for select to authenticated
  using (author_id not in (select private.hidden_people()));
drop policy if exists "hide blocked people" on public.messages;
create policy "hide blocked people" on public.messages as restrictive for select to authenticated
  using ((sender_id is null or sender_id not in (select private.hidden_people()))
    and conversation_id not in (select private.hidden_chats()));
drop policy if exists "hide blocked people" on public.conversations;
create policy "hide blocked people" on public.conversations as restrictive for select to authenticated
  using (id not in (select private.hidden_chats()));

----------------------------------------------------------------------------
-- 4. Contact. Messages and one-to-one calls need a friendship, which blocking ends, so what's
--    left is new friend requests and calls in groups you're both in.
----------------------------------------------------------------------------
create or replace function private.refuse_blocked_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.blocked_between(new.requester_id, new.addressee_id) then
    -- The same words as for someone who turned friend requests off, so it doesn't reveal a block.
    raise exception 'This musician isn''t accepting friend requests from you right now.' using errcode = 'P0001', hint = 'requests_closed';
  end if;
  return new;
end;
$$;
drop trigger if exists refuse_blocked_request on public.friendships;
create trigger refuse_blocked_request before insert on public.friendships
  for each row execute function private.refuse_blocked_request();

-- Calls connect people directly, so two people with a block between them can't be on the same one.
create or replace function private.refuse_blocked_call()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.state = 'joined' and exists (
    select 1 from public.live_participants(new.call_id) p where private.blocked_between(p.user_id, new.user_id)
  ) then
    raise exception 'You can''t join this call right now.' using errcode = 'P0001', hint = 'call_refused';
  end if;
  return new;
end;
$$;
drop trigger if exists refuse_blocked_call on public.call_participants;
create trigger refuse_blocked_call before insert or update of state, session_id on public.call_participants
  for each row execute function private.refuse_blocked_call();

-- The same as in calls.sql, leaving out calls you couldn't join, so they don't ring.
create or replace function public.active_calls()
returns table (id uuid, conversation_id uuid, started_by uuid, kind text, is_group boolean, ringing boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, c.conversation_id, c.started_by, c.kind, v.kind = 'group',
    c.started_by is distinct from auth.uid()
      and c.started_at > now() - interval '45 seconds'
      and not exists (select 1 from public.call_participants p where p.call_id = c.id and p.user_id = auth.uid())
  from public.calls c
  join public.conversations v on v.id = c.conversation_id
  where c.ended_at is null and public.is_conversation_member(c.conversation_id)
    and exists (select 1 from public.live_participants(c.id))
    and not exists (select 1 from public.live_participants(c.id) p where private.blocked_between(p.user_id, auth.uid()));
$$;

----------------------------------------------------------------------------
-- 5. Blocking, unblocking, and your list.
----------------------------------------------------------------------------
create or replace function public.block_member(person uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_call uuid;
begin
  if person = auth.uid() then
    raise exception 'You can''t block yourself.' using errcode = 'P0001';
  end if;
  insert into public.blocks (blocker_id, blocked_id) values (auth.uid(), person) on conflict do nothing;
  -- Ends the friendship, or a request either of you sent.
  delete from public.friendships
    where (requester_id = auth.uid() and addressee_id = person) or (requester_id = person and addressee_id = auth.uid());
  for current_call in
    select c.id from public.calls c
    where c.ended_at is null and c.conversation_id in (select private.hidden_chats())
  loop
    perform public.end_call(current_call);
  end loop;
  -- On a group call together right now: you leave it.
  update public.call_participants mine set state = 'left'
    where mine.user_id = auth.uid() and mine.state = 'joined'
      and exists (select 1 from public.live_participants(mine.call_id) p where p.user_id = person);
end;
$$;

-- Unblocking doesn't make you friends again.
create or replace function public.unblock_member(person uuid)
returns void
language sql
security definer
set search_path = ''
as $$ delete from public.blocks where blocker_id = auth.uid() and blocked_id = person; $$;

-- Their profiles are hidden from you, so this is how Settings can still show who they are.
create or replace function public.my_blocks()
returns table (id uuid, username text, name text, avatar_url text, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select b.blocked_id, p.username, p.name, p.avatar_url, b.created_at
  from public.blocks b left join public.profiles p on p.id = b.blocked_id
  where b.blocker_id = auth.uid()
  order by b.created_at desc;
$$;

revoke execute on function public.active_calls() from public, anon;
revoke execute on function public.block_member(uuid) from public, anon;
revoke execute on function public.unblock_member(uuid) from public, anon;
revoke execute on function public.my_blocks() from public, anon;
grant execute on function public.active_calls() to authenticated;
grant execute on function public.block_member(uuid) to authenticated;
grant execute on function public.unblock_member(uuid) to authenticated;
grant execute on function public.my_blocks() to authenticated;
notify pgrst, 'reload schema';
