-- Voice and video calls in chats.
-- Run this once in the Supabase dashboard (SQL Editor -> New query -> paste -> Run),
-- after messages.sql. It is safe to run again.
--
-- Sound and picture go straight between people's browsers and never touch the database.
-- These tables only handle ringing, who's on the call, and helping the browsers find each other.

----------------------------------------------------------------------------
-- 1. Tables. Calls and who's on them only change through the functions below.
----------------------------------------------------------------------------
create table if not exists public.calls (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations on delete cascade,
  started_by uuid references public.profiles on delete set null,
  kind text not null check (kind in ('audio', 'video')),
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
-- A chat has one call at a time.
create unique index if not exists calls_one_per_chat on public.calls (conversation_id) where ended_at is null;

create table if not exists public.call_participants (
  call_id uuid not null references public.calls on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  -- The browser tab they're on the call with. Joining from another device takes over.
  session_id uuid,
  state text not null check (state in ('joined', 'left', 'declined')),
  -- Kept fresh while they're on the call, so a crashed browser doesn't stay on it forever.
  last_seen_at timestamptz not null default now(),
  primary key (call_id, user_id)
);

-- The connection details two browsers swap to reach each other. Deleted when the call ends.
create table if not exists public.call_signals (
  id bigint generated always as identity primary key,
  call_id uuid not null references public.calls on delete cascade,
  from_user uuid not null default auth.uid() references public.profiles on delete cascade,
  from_session uuid not null,
  to_user uuid not null references public.profiles on delete cascade,
  to_session uuid not null,
  payload jsonb not null check (octet_length(payload::text) <= 100000),
  created_at timestamptz not null default now()
);
create index if not exists call_signals_to on public.call_signals (to_session, id);
create index if not exists call_signals_call on public.call_signals (call_id);

alter table public.calls enable row level security;
alter table public.call_participants enable row level security;
alter table public.call_signals enable row level security;
revoke insert, update, delete, truncate on public.calls, public.call_participants from anon, authenticated;
revoke update, delete, truncate on public.call_signals from anon, authenticated;
grant select on public.calls, public.call_participants to authenticated;
grant select, insert on public.call_signals to authenticated;

----------------------------------------------------------------------------
-- 2. Who can see what.
----------------------------------------------------------------------------
create or replace function public.can_see_call(call uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.calls c where c.id = call and public.is_conversation_member(c.conversation_id));
$$;

-- Whether you're on this call with this tab, and the other person is on it with theirs.
create or replace function public.can_signal(call uuid, my_session uuid, other uuid, other_session uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.calls c
    join public.call_participants mine on mine.call_id = c.id and mine.user_id = auth.uid()
      and mine.session_id = my_session and mine.state = 'joined'
    join public.call_participants theirs on theirs.call_id = c.id and theirs.user_id = other
      and theirs.session_id = other_session and theirs.state = 'joined'
    where c.id = call and c.ended_at is null
  );
$$;

drop policy if exists "members see calls" on public.calls;
create policy "members see calls" on public.calls
  for select to authenticated using (public.is_conversation_member(conversation_id));
drop policy if exists "members see who is on a call" on public.call_participants;
create policy "members see who is on a call" on public.call_participants
  for select to authenticated using (public.can_see_call(call_id));
drop policy if exists "see signals sent to you" on public.call_signals;
create policy "see signals sent to you" on public.call_signals
  for select to authenticated using (to_user = auth.uid());
drop policy if exists "signal people on your call" on public.call_signals;
create policy "signal people on your call" on public.call_signals
  for insert to authenticated
  with check (from_user = auth.uid() and public.can_signal(call_id, from_session, to_user, to_session));

----------------------------------------------------------------------------
-- 3. Starting, joining, declining and leaving.
----------------------------------------------------------------------------
-- Who's on a call right now. Leaves out crashed browsers and people removed from the group.
create or replace function public.live_participants(call uuid)
returns table (user_id uuid, session_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select p.user_id, p.session_id
  from public.call_participants p
  join public.calls c on c.id = p.call_id and c.ended_at is null
  join public.conversation_members m on m.conversation_id = c.conversation_id and m.user_id = p.user_id
  where p.call_id = call and p.state = 'joined' and p.last_seen_at > now() - interval '75 seconds';
$$;

create or replace function public.end_call(call uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.calls set ended_at = now() where id = call and ended_at is null;
  delete from public.call_signals where call_id = call;
$$;

create or replace function public.join_call(call uuid, session uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  conv uuid;
begin
  -- One at a time, so the limit holds and people joining together always see each other.
  select c.conversation_id into conv from public.calls c where c.id = call and c.ended_at is null for update;
  if conv is null or not public.can_send_message(conv) then
    raise exception 'This call has ended.' using errcode = 'P0001', hint = 'call_ended';
  end if;
  if (select count(*) from public.live_participants(call) p where p.user_id <> auth.uid()) >= 6 then
    raise exception 'This call is full. Up to 6 people can be on a call.' using errcode = 'P0001', hint = 'call_full';
  end if;
  insert into public.call_participants (call_id, user_id, session_id, state) values (call, auth.uid(), session, 'joined')
  on conflict (call_id, user_id) do update set session_id = excluded.session_id, state = 'joined', last_seen_at = now();
end;
$$;

-- Starts a call, or joins the one already going on in this chat. Returns the call's id.
create or replace function public.start_call(conv uuid, call_kind text, session uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_call uuid;
begin
  if not public.can_send_message(conv) then
    raise exception 'You can''t call here. You may no longer be friends, or you''ve left this group.' using errcode = 'P0001';
  end if;
  -- If two people call each other at the same moment, the second one joins the first one's call.
  perform 1 from public.conversations where id = conv for update;
  select c.id into current_call from public.calls c where c.conversation_id = conv and c.ended_at is null;
  if current_call is not null and not exists (select 1 from public.live_participants(current_call)) then
    perform public.end_call(current_call);
    current_call := null;
  end if;
  if current_call is null then
    insert into public.calls (conversation_id, started_by, kind) values (conv, auth.uid(), call_kind) returning id into current_call;
    insert into public.messages (conversation_id, sender_id, kind, body)
    values (conv, auth.uid(), 'system', case call_kind when 'video' then 'started a video call' else 'started a call' end);
  end if;
  perform public.join_call(current_call, session);
  return current_call;
end;
$$;

-- Hangs up. One-to-one calls end for both people; group calls end when the last person leaves.
create or replace function public.leave_call(call uuid, session uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.calls where id = call for update;
  update public.call_participants set state = 'left'
    where call_id = call and user_id = auth.uid() and session_id = session and state = 'joined';
  if not found then return; end if;
  if (select k.kind from public.conversations k join public.calls c on c.conversation_id = k.id where c.id = call) = 'direct'
    or not exists (select 1 from public.live_participants(call)) then
    perform public.end_call(call);
  end if;
end;
$$;

-- Stops the ringing on all your devices. In a one-to-one chat it also ends the call.
create or replace function public.decline_call(call uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  conv uuid;
begin
  select c.conversation_id into conv from public.calls c where c.id = call and c.ended_at is null for update;
  if conv is null or not public.is_conversation_member(conv) then return; end if;
  insert into public.call_participants (call_id, user_id, state) values (call, auth.uid(), 'declined')
  on conflict (call_id, user_id) do nothing;
  -- Already answered on another device: leave that alone.
  if not found then return; end if;
  if (select kind from public.conversations where id = conv) = 'direct' then
    perform public.end_call(call);
  end if;
end;
$$;

create or replace function public.call_heartbeat(call uuid, session uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.call_participants set last_seen_at = now()
  where call_id = call and user_id = auth.uid() and session_id = session and state = 'joined';
$$;

-- Who's on a call you can see.
create or replace function public.call_people(call uuid)
returns table (user_id uuid, session_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select p.user_id, p.session_id from public.live_participants(call) p where public.can_see_call(call);
$$;

-- Calls going on in your chats, and whether they should be ringing for you.
-- blocks.sql replaces this with one that respects blocks: run it again after this file.
drop function if exists public.active_calls();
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
    and exists (select 1 from public.live_participants(c.id));
$$;

-- live_participants and end_call are only for the functions above.
revoke execute on function public.live_participants(uuid) from public, anon, authenticated;
revoke execute on function public.end_call(uuid) from public, anon, authenticated;
revoke execute on function public.can_see_call(uuid) from public, anon;
revoke execute on function public.can_signal(uuid, uuid, uuid, uuid) from public, anon;
revoke execute on function public.join_call(uuid, uuid) from public, anon;
revoke execute on function public.start_call(uuid, text, uuid) from public, anon;
revoke execute on function public.leave_call(uuid, uuid) from public, anon;
revoke execute on function public.decline_call(uuid) from public, anon;
revoke execute on function public.call_heartbeat(uuid, uuid) from public, anon;
revoke execute on function public.call_people(uuid) from public, anon;
revoke execute on function public.active_calls() from public, anon;
grant execute on function public.can_see_call(uuid) to authenticated;
grant execute on function public.can_signal(uuid, uuid, uuid, uuid) to authenticated;
grant execute on function public.join_call(uuid, uuid) to authenticated;
grant execute on function public.start_call(uuid, text, uuid) to authenticated;
grant execute on function public.leave_call(uuid, uuid) to authenticated;
grant execute on function public.decline_call(uuid) to authenticated;
grant execute on function public.call_heartbeat(uuid, uuid) to authenticated;
grant execute on function public.call_people(uuid) to authenticated;
grant execute on function public.active_calls() to authenticated;

----------------------------------------------------------------------------
-- 4. Live updates: ringing, people joining and leaving, and connecting.
--    Supabase Realtime still applies the policies above.
----------------------------------------------------------------------------
do $$
declare
  wanted text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach wanted in array array['calls', 'call_participants', 'call_signals'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = wanted) then
        execute format('alter publication supabase_realtime add table public.%I', wanted);
      end if;
    end loop;
  end if;
end;
$$;
