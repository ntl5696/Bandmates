-- Muting chats: no sound for new messages in chats you've muted.
-- Run this once in the Supabase dashboard (SQL Editor -> New query -> paste -> Run),
-- after messages.sql. It is safe to run again.

-- Kept apart from conversation_members, which everyone in a chat can see:
-- nobody else can tell that you've muted them.
create table if not exists public.chat_mutes (
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  conversation_id uuid not null references public.conversations on delete cascade,
  -- When the mute ends. Empty means until you turn it back on.
  muted_until timestamptz,
  primary key (user_id, conversation_id)
);
alter table public.chat_mutes enable row level security;
grant select, insert, update, delete on public.chat_mutes to authenticated;

drop policy if exists "see own mutes" on public.chat_mutes;
create policy "see own mutes" on public.chat_mutes
  for select to authenticated using (user_id = auth.uid());
drop policy if exists "mute own chats" on public.chat_mutes;
create policy "mute own chats" on public.chat_mutes
  for insert to authenticated with check (user_id = auth.uid() and public.is_conversation_member(conversation_id));
drop policy if exists "change own mutes" on public.chat_mutes;
create policy "change own mutes" on public.chat_mutes
  for update to authenticated using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.is_conversation_member(conversation_id));
drop policy if exists "unmute own chats" on public.chat_mutes;
create policy "unmute own chats" on public.chat_mutes
  for delete to authenticated using (user_id = auth.uid());
