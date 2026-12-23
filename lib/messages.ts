import type { PostgrestError } from "@supabase/supabase-js";
import { supabase } from "./supabase";

export type ConversationSummary = {
  id: string;
  kind: "direct" | "group";
  name: string | null;
  last_message_at: string;
  last_body: string | null;
  last_kind: "text" | "system" | null;
  last_sender_id: string | null;
  unread_count: number;
  /** Everyone in the chat except you. */
  member_ids: string[];
};

export type Message = {
  id: string;
  conversation_id: string;
  sender_id: string | null;
  kind: "text" | "system";
  body: string;
  created_at: string;
};

export type Member = { conversation_id: string; user_id: string; last_read_at: string; joined_at: string; role: "admin" | "member" };

export const MESSAGE_LIMIT = 2000;
const PAGE = 50;

/** Fired when you read or send messages, so the header badge can update. */
export const MESSAGES_CHANGED_EVENT = "bandmates:messages-changed";
export const messagesChanged = () => window.dispatchEvent(new Event(MESSAGES_CHANGED_EVENT));

export function messagesErrorMessage(error: PostgrestError | Error) {
  const code = "code" in error ? error.code : "";
  const notSetUp = ["42P01", "42883", "PGRST202", "PGRST205"].includes(code)
    || (/conversations|my_conversations|messages/.test(error.message) && /exist|find/.test(error.message));
  if (notSetUp) {
    return "Messages aren't set up in the database yet. Run supabase/messages.sql in the Supabase SQL Editor.";
  }
  if (code === "42501" || /row-level security/.test(error.message)) {
    return "You can't send messages here. You may no longer be friends, or you've left this group.";
  }
  return error.message;
}

async function rpc<T>(name: string, args?: Record<string, unknown>) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(messagesErrorMessage(error));
  return data as T;
}

export const listConversations = () => rpc<ConversationSummary[]>("my_conversations");
export const unreadConversationsCount = () => rpc<number>("unread_conversations_count");
export const startDirectChat = (other: string) => rpc<string>("start_direct_chat", { other });
export const createGroupChat = (name: string, memberIds: string[]) => rpc<string>("create_group_chat", { group_name: name, member_ids: memberIds });
export const addGroupMembers = (conversationId: string, memberIds: string[]) => rpc<void>("add_group_members", { conv: conversationId, member_ids: memberIds });
export const renameGroup = (conversationId: string, name: string) => rpc<void>("rename_group", { conv: conversationId, new_name: name });
export const leaveGroup = (conversationId: string) => rpc<void>("leave_group", { conv: conversationId });
/** Group admins only. */
export const removeGroupMember = (conversationId: string, member: string) => rpc<void>("remove_group_member", { conv: conversationId, member });
/** Group admins only. A group always keeps at least one admin. */
export const setGroupAdmin = (conversationId: string, member: string, makeAdmin: boolean) => rpc<void>("set_group_admin", { conv: conversationId, member, make_admin: makeAdmin });

export async function markRead(conversationId: string) {
  await rpc<void>("mark_conversation_read", { conv: conversationId });
  messagesChanged();
}

/** The newest messages, or the ones before a time when scrolling back. Oldest first. */
export async function loadMessages(conversationId: string, before?: string) {
  let query = supabase.from("messages").select("*").eq("conversation_id", conversationId)
    .order("created_at", { ascending: false }).limit(PAGE);
  if (before) query = query.lt("created_at", before);
  const { data, error } = await query;
  if (error) throw new Error(messagesErrorMessage(error));
  const messages = (data as Message[]).reverse();
  return { messages, hasMore: data.length === PAGE };
}

export async function loadConversation(conversationId: string) {
  const [conversation, members] = await Promise.all([
    supabase.from("conversations").select("id, kind, name, created_by").eq("id", conversationId).maybeSingle(),
    supabase.from("conversation_members").select("*").eq("conversation_id", conversationId),
  ]);
  const error = conversation.error ?? members.error;
  if (error) throw new Error(messagesErrorMessage(error));
  return {
    conversation: conversation.data as { id: string; kind: "direct" | "group"; name: string | null; created_by: string | null } | null,
    members: (members.data ?? []) as Member[],
  };
}

export async function sendMessage(conversationId: string, me: string, body: string) {
  const { data, error } = await supabase.from("messages")
    .insert({ conversation_id: conversationId, sender_id: me, body: body.trim() })
    .select().single();
  if (error) throw new Error(messagesErrorMessage(error));
  return data as Message;
}

export async function unsendMessage(messageId: string) {
  const { error } = await supabase.from("messages").delete().eq("id", messageId);
  if (error) throw new Error(messagesErrorMessage(error));
}

/** "Sam, Alex and 2 others": a group's name when nobody has named it. */
export function memberNames(names: string[]) {
  if (names.length === 0) return "Just you";
  if (names.length <= 3) return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} others`;
}

/** Inbox times: "3:41 PM" today, "Mon" this week, "Mar 4" this year, then "Mar 4, 2025". */
export function shortTime(iso: string) {
  const date = new Date(iso);
  const now = new Date();
  const days = (now.getTime() - date.getTime()) / 86400000;
  if (date.toDateString() === now.toDateString()) return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (days < 6) return date.toLocaleDateString([], { weekday: "short" });
  if (date.getFullYear() === now.getFullYear()) return date.toLocaleDateString([], { month: "short", day: "numeric" });
  return date.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
}

/** The divider between days in a chat: "Today", "Yesterday", "Monday, March 4". */
export function dayLabel(iso: string) {
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric", ...(date.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }) });
}
