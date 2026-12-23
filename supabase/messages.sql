-- Messages: one-to-one chats between friends, and group chats.
-- Run this once in the Supabase dashboard (SQL Editor -> New query -> paste -> Run),
-- after friends.sql. It is safe to run again.

----------------------------------------------------------------------------
-- 1. Tables.
----------------------------------------------------------------------------
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('direct', 'group')),
  name text check (name is null or char_length(name) between 1 and 60),
  -- "<smaller user id>:<larger user id>", so two friends only ever have one chat.
  direct_key text unique,
  created_by uuid references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  check ((kind = 'direct') = (direct_key is not null)),
  check (kind = 'group' or name is null)
);

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  joined_at timestamptz not null default now(),
  -- Messages at or after this time, from other people, are unread.
  last_read_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
create index if not exists conversation_members_user on public.conversation_members (user_id);

-- Group admins can remove people and make others admins. Whoever starts a group is its first admin.
alter table public.conversation_members add column if not exists role text not null default 'member';
alter table public.conversation_members drop constraint if exists conversation_members_role_check;
alter table public.conversation_members add constraint conversation_members_role_check check (role in ('admin', 'member'));

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations on delete cascade,
  sender_id uuid default auth.uid() references public.profiles on delete set null,
  -- 'system' messages describe group changes: "created the group", "added Sam".
  kind text not null default 'text' check (kind in ('text', 'system')),
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists messages_by_conversation on public.messages (conversation_id, created_at desc);

-- The note someone can add to a friend request. It becomes the first message of
-- the chat when the request is accepted, and is then cleared from the request
-- (accepted friendships are visible to other members).
alter table public.friendships add column if not exists message text;
alter table public.friendships drop constraint if exists friendships_message_check;
alter table public.friendships add constraint friendships_message_check check (message is null or char_length(message) <= 500);

alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;

----------------------------------------------------------------------------
-- 2. Helpers used by the policies.
----------------------------------------------------------------------------
create or replace function public.is_conversation_member(conv uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.conversation_members m where m.conversation_id = conv and m.user_id = auth.uid());
$$;

create or replace function public.are_friends(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and least(f.requester_id, f.addressee_id) = least(a, b)
      and greatest(f.requester_id, f.addressee_id) = greatest(a, b)
  );
$$;

-- You can write in a group you're in, and in a one-to-one chat while you're still friends.
create or replace function public.can_send_message(conv uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.conversation_members m
    join public.conversations c on c.id = m.conversation_id
    where m.conversation_id = conv and m.user_id = auth.uid()
      and (
        c.kind = 'group'
        or exists (
          select 1 from public.conversation_members other
          where other.conversation_id = conv and other.user_id <> auth.uid()
            and public.are_friends(auth.uid(), other.user_id)
        )
      )
  );
$$;

----------------------------------------------------------------------------
-- 3. Policies. Chats are only visible to their members. Creating chats and
--    changing members goes through the functions below, never directly.
----------------------------------------------------------------------------
drop policy if exists "members see conversations" on public.conversations;
create policy "members see conversations" on public.conversations
  for select to authenticated using (public.is_conversation_member(id));

drop policy if exists "members see members" on public.conversation_members;
create policy "members see members" on public.conversation_members
  for select to authenticated using (public.is_conversation_member(conversation_id));

drop policy if exists "members read messages" on public.messages;
create policy "members read messages" on public.messages
  for select to authenticated using (public.is_conversation_member(conversation_id));

drop policy if exists "members send messages" on public.messages;
create policy "members send messages" on public.messages
  for insert to authenticated
  with check (sender_id = auth.uid() and kind = 'text' and public.can_send_message(conversation_id));

-- "Unsend": you can delete your own messages.
drop policy if exists "unsend own messages" on public.messages;
create policy "unsend own messages" on public.messages
  for delete to authenticated using (sender_id = auth.uid() and kind = 'text');

----------------------------------------------------------------------------
-- 4. Keep the inbox order and your own read position up to date.
----------------------------------------------------------------------------
create or replace function public.after_message_sent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.conversations
    set last_message_at = greatest(last_message_at, new.created_at)
    where id = new.conversation_id;
  if new.sender_id is not null then
    update public.conversation_members
      set last_read_at = greatest(last_read_at, new.created_at)
      where conversation_id = new.conversation_id and user_id = new.sender_id;
  end if;
  return new;
end;
$$;

drop trigger if exists after_message_sent on public.messages;
create trigger after_message_sent after insert on public.messages
  for each row execute function public.after_message_sent();

----------------------------------------------------------------------------
-- 5. One-to-one chats. Accepting a friend request opens the chat, with the
--    request's note (if any) as its first message.
----------------------------------------------------------------------------
create or replace function public.ensure_direct_chat(a uuid, b uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  key text := least(a, b)::text || ':' || greatest(a, b)::text;
  cid uuid;
begin
  insert into public.conversations (kind, direct_key, created_by) values ('direct', key, a)
    on conflict (direct_key) do nothing
    returning id into cid;
  if cid is null then
    select id into cid from public.conversations where direct_key = key;
  end if;
  insert into public.conversation_members (conversation_id, user_id) values (cid, a), (cid, b)
    on conflict do nothing;
  return cid;
end;
$$;
-- Only used inside the database.
revoke execute on function public.ensure_direct_chat(uuid, uuid) from public, anon, authenticated;

create or replace function public.on_friend_request_accepted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  cid uuid;
  note text := nullif(trim(new.message), '');
begin
  cid := public.ensure_direct_chat(new.requester_id, new.addressee_id);
  if note is not null then
    -- Dated when the request was sent, so it reads as the start of the chat.
    insert into public.messages (conversation_id, sender_id, body, created_at)
      values (cid, new.requester_id, note, new.created_at);
  end if;
  new.message := null;
  return new;
end;
$$;

drop trigger if exists on_friend_request_accepted on public.friendships;
create trigger on_friend_request_accepted before update of status on public.friendships
  for each row when (old.status = 'pending' and new.status = 'accepted')
  execute function public.on_friend_request_accepted();

create or replace function public.start_direct_chat(other uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.are_friends(auth.uid(), other) then
    raise exception 'You can only message your friends.' using errcode = 'P0001';
  end if;
  return public.ensure_direct_chat(auth.uid(), other);
end;
$$;

----------------------------------------------------------------------------
-- 6. Group chats. You can start a group with your friends, and anyone in a
--    group can add their own friends to it.
----------------------------------------------------------------------------
create or replace function public.names_of(people uuid[])
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select string_agg(p.name, ', ' order by p.name) from public.profiles p where p.id = any(people);
$$;
revoke execute on function public.names_of(uuid[]) from public, anon, authenticated;

create or replace function public.create_group_chat(group_name text, member_ids uuid[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  others uuid[];
  cid uuid;
begin
  select coalesce(array_agg(distinct m), '{}') into others from unnest(member_ids) m where m <> me;
  if cardinality(others) < 2 then
    raise exception 'Pick at least two friends for a group.' using errcode = 'P0001';
  end if;
  if cardinality(others) > 49 then
    raise exception 'Groups can have up to 50 people.' using errcode = 'P0001';
  end if;
  if exists (select 1 from unnest(others) m where not public.are_friends(me, m)) then
    raise exception 'You can only add your friends to a group.' using errcode = 'P0001';
  end if;

  insert into public.conversations (kind, name, created_by)
    values ('group', nullif(trim(group_name), ''), me)
    returning id into cid;
  insert into public.conversation_members (conversation_id, user_id, role) values (cid, me, 'admin');
  insert into public.conversation_members (conversation_id, user_id) select cid, m from unnest(others) m;
  insert into public.messages (conversation_id, sender_id, kind, body) values (cid, me, 'system', 'created the group');
  return cid;
end;
$$;

create or replace function public.add_group_members(conv uuid, member_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  added uuid[];
begin
  if not exists (
    select 1 from public.conversations c join public.conversation_members m on m.conversation_id = c.id
    where c.id = conv and c.kind = 'group' and m.user_id = me
  ) then
    raise exception 'You''re not in this group.' using errcode = 'P0001';
  end if;
  select coalesce(array_agg(distinct m), '{}') into added from unnest(member_ids) m
    where not exists (select 1 from public.conversation_members x where x.conversation_id = conv and x.user_id = m);
  if cardinality(added) = 0 then return; end if;
  if exists (select 1 from unnest(added) m where not public.are_friends(me, m)) then
    raise exception 'You can only add your friends to a group.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.conversation_members where conversation_id = conv) + cardinality(added) > 50 then
    raise exception 'Groups can have up to 50 people.' using errcode = 'P0001';
  end if;
  insert into public.conversation_members (conversation_id, user_id) select conv, m from unnest(added) m;
  insert into public.messages (conversation_id, sender_id, kind, body)
    values (conv, me, 'system', left('added ' || public.names_of(added), 2000));
end;
$$;

create or replace function public.rename_group(conv uuid, new_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  cleaned text := nullif(trim(new_name), '');
begin
  if not exists (
    select 1 from public.conversations c join public.conversation_members m on m.conversation_id = c.id
    where c.id = conv and c.kind = 'group' and m.user_id = auth.uid()
  ) then
    raise exception 'You''re not in this group.' using errcode = 'P0001';
  end if;
  update public.conversations set name = cleaned where id = conv;
  insert into public.messages (conversation_id, sender_id, kind, body)
    values (conv, auth.uid(), 'system', case when cleaned is null then 'removed the group name' else 'named the group "' || cleaned || '"' end);
end;
$$;

create or replace function public.leave_group(conv uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.conversations c join public.conversation_members m on m.conversation_id = c.id
    where c.id = conv and c.kind = 'group' and m.user_id = auth.uid()
  ) then
    raise exception 'You''re not in this group.' using errcode = 'P0001';
  end if;
  insert into public.messages (conversation_id, sender_id, kind, body) values (conv, auth.uid(), 'system', 'left the group');
  delete from public.conversation_members where conversation_id = conv and user_id = auth.uid();
  -- The last person out takes the group with them.
  delete from public.conversations c
    where c.id = conv and not exists (select 1 from public.conversation_members m where m.conversation_id = conv);
  perform public.keep_a_group_admin(conv);
end;
$$;

-- When a group has people but no admin left, the person who has been in it longest becomes admin.
create or replace function public.keep_a_group_admin(conv uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  heir uuid;
begin
  if exists (select 1 from public.conversation_members where conversation_id = conv and role = 'admin') then return; end if;
  select user_id into heir from public.conversation_members
    where conversation_id = conv order by joined_at, user_id limit 1;
  if heir is null then return; end if;
  update public.conversation_members set role = 'admin' where conversation_id = conv and user_id = heir;
  insert into public.messages (conversation_id, sender_id, kind, body) values (conv, heir, 'system', 'is now an admin');
end;
$$;
revoke execute on function public.keep_a_group_admin(uuid) from public, anon, authenticated;

create or replace function public.is_group_admin(conv uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.conversations c join public.conversation_members m on m.conversation_id = c.id
    where c.id = conv and c.kind = 'group' and m.user_id = auth.uid() and m.role = 'admin'
  );
$$;

-- Admins only. To take yourself out, leave the group instead.
create or replace function public.remove_group_member(conv uuid, member uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_group_admin(conv) then
    raise exception 'Only group admins can remove people.' using errcode = 'P0001';
  end if;
  if member = auth.uid() then
    raise exception 'To take yourself out, leave the group.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.conversation_members where conversation_id = conv and user_id = member) then
    raise exception 'That person isn''t in this group.' using errcode = 'P0001';
  end if;
  delete from public.conversation_members where conversation_id = conv and user_id = member;
  insert into public.messages (conversation_id, sender_id, kind, body)
    values (conv, auth.uid(), 'system', left('removed ' || coalesce(public.names_of(array[member]), 'someone'), 2000));
end;
$$;

-- Admins only. Makes someone an admin, or takes it away. A group always keeps at least one admin.
create or replace function public.set_group_admin(conv uuid, member uuid, make_admin boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  name text;
begin
  if not public.is_group_admin(conv) then
    raise exception 'Only group admins can change admins.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.conversation_members where conversation_id = conv and user_id = member) then
    raise exception 'That person isn''t in this group.' using errcode = 'P0001';
  end if;
  if not make_admin and not exists (
    select 1 from public.conversation_members where conversation_id = conv and role = 'admin' and user_id <> member
  ) then
    raise exception 'A group needs at least one admin. Make someone else an admin first.' using errcode = 'P0001';
  end if;
  update public.conversation_members set role = case when make_admin then 'admin' else 'member' end
    where conversation_id = conv and user_id = member and role <> case when make_admin then 'admin' else 'member' end;
  if not found then return; end if;
  name := coalesce(public.names_of(array[member]), 'someone');
  insert into public.messages (conversation_id, sender_id, kind, body) values (
    conv, auth.uid(), 'system',
    left(case
      when member = auth.uid() then 'is no longer an admin'
      when make_admin then 'made ' || name || ' an admin'
      else 'removed ' || name || ' as an admin'
    end, 2000)
  );
end;
$$;

-- Groups made before admins existed: their creator becomes admin, or the longest member if the creator left.
update public.conversation_members m set role = 'admin'
  from public.conversations c
  where c.id = m.conversation_id and c.kind = 'group' and m.user_id = c.created_by
    and not exists (select 1 from public.conversation_members a where a.conversation_id = c.id and a.role = 'admin');
update public.conversation_members m set role = 'admin'
  where (m.conversation_id, m.user_id) in (
    select distinct on (x.conversation_id) x.conversation_id, x.user_id
    from public.conversation_members x
    join public.conversations c on c.id = x.conversation_id and c.kind = 'group'
    where not exists (select 1 from public.conversation_members a where a.conversation_id = x.conversation_id and a.role = 'admin')
    order by x.conversation_id, x.joined_at, x.user_id
  );

----------------------------------------------------------------------------
-- 7. Reading: the inbox, unread counts, and marking a chat as read.
----------------------------------------------------------------------------
drop function if exists public.my_conversations();
create or replace function public.my_conversations()
returns table (
  id uuid,
  kind text,
  name text,
  last_message_at timestamptz,
  last_body text,
  last_kind text,
  last_sender_id uuid,
  unread_count integer,
  member_ids uuid[]
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    c.id, c.kind, c.name, c.last_message_at,
    lm.body, lm.kind, lm.sender_id,
    (select count(*)::integer from public.messages x
      where x.conversation_id = c.id and x.created_at >= me.last_read_at
        and x.sender_id is distinct from auth.uid()),
    array(select o.user_id from public.conversation_members o
      where o.conversation_id = c.id and o.user_id <> auth.uid() order by o.joined_at)
  from public.conversation_members me
  join public.conversations c on c.id = me.conversation_id
  left join lateral (
    select m.body, m.kind, m.sender_id from public.messages m
    where m.conversation_id = c.id order by m.created_at desc limit 1
  ) lm on true
  where me.user_id = auth.uid()
    -- One-to-one chats show up once someone has said something.
    and (c.kind = 'group' or lm.body is not null)
  order by c.last_message_at desc;
$$;

create or replace function public.unread_conversations_count()
returns integer
language sql
stable
security invoker
set search_path = ''
as $$
  select count(*)::integer from public.my_conversations() where unread_count > 0;
$$;

create or replace function public.mark_conversation_read(conv uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.conversation_members set last_read_at = now()
  where conversation_id = conv and user_id = auth.uid();
$$;

grant execute on function public.start_direct_chat(uuid) to authenticated;
grant execute on function public.create_group_chat(text, uuid[]) to authenticated;
grant execute on function public.add_group_members(uuid, uuid[]) to authenticated;
grant execute on function public.rename_group(uuid, text) to authenticated;
grant execute on function public.leave_group(uuid) to authenticated;
grant execute on function public.remove_group_member(uuid, uuid) to authenticated;
grant execute on function public.set_group_admin(uuid, uuid, boolean) to authenticated;
grant execute on function public.my_conversations() to authenticated;
grant execute on function public.unread_conversations_count() to authenticated;
grant execute on function public.mark_conversation_read(uuid) to authenticated;

----------------------------------------------------------------------------
-- 8. Live updates: new messages and read receipts arrive without refreshing.
--    Supabase Realtime still applies the policies above.
----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages') then
      alter publication supabase_realtime add table public.messages;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversation_members') then
      alter publication supabase_realtime add table public.conversation_members;
    end if;
  end if;
end;
$$;
