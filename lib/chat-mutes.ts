import type { PostgrestError } from "@supabase/supabase-js";
import { supabase } from "./supabase";

/** When each muted chat's mute ends, by chat id. `null` means until it's turned back on. */
export type ChatMutes = Map<string, string | null>;

type MuteRow = { conversation_id: string; muted_until: string | null };

function mutesErrorMessage(error: PostgrestError) {
  return ["42P01", "PGRST205"].includes(error.code)
    ? "Muting chats isn't set up in the database yet. Run supabase/chat-mutes.sql in the Supabase SQL Editor."
    : error.message;
}

/** Your muted chats. Nobody else can see these. */
export async function loadMutes(): Promise<ChatMutes> {
  const { data, error } = await supabase.from("chat_mutes").select("conversation_id, muted_until");
  if (error) throw new Error(mutesErrorMessage(error));
  return new Map((data as MuteRow[]).map(row => [row.conversation_id, row.muted_until]));
}

/** Whether a mute is still on. `undefined` means the chat isn't muted. */
export function isMuted(until: string | null | undefined, now = Date.now()) {
  return until === null || (until !== undefined && Date.parse(until) > now);
}

/** Mutes a chat for some hours, or until it's turned back on. Returns when the mute ends. */
export async function muteChat(conversationId: string, me: string, hours: number | null) {
  const until = hours === null ? null : new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
  const { error } = await supabase.from("chat_mutes").upsert({ user_id: me, conversation_id: conversationId, muted_until: until });
  if (error) throw new Error(mutesErrorMessage(error));
  return until;
}

export async function unmuteChat(conversationId: string, me: string) {
  const { error } = await supabase.from("chat_mutes").delete().eq("user_id", me).eq("conversation_id", conversationId);
  if (error) throw new Error(mutesErrorMessage(error));
}
