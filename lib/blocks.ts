import type { PostgrestError } from "@supabase/supabase-js";
import { FRIENDS_CHANGED_EVENT } from "./friends";
import { messagesChanged } from "./messages";
import { POSTS_CHANGED_EVENT } from "./posts";
import { forgetProfile } from "./profile-cache";
import { supabase } from "./supabase";

/** Someone you've blocked. Without a username if they've since deleted their profile. */
export type BlockedMember = { id: string; username: string | null; name: string | null; avatar_url: string | null; created_at: string };

function blocksErrorMessage(error: PostgrestError) {
  if (["42P01", "42883", "PGRST202", "PGRST205"].includes(error.code)) {
    return "Blocking isn't set up in the database yet. Run supabase/blocks.sql in the Supabase SQL Editor.";
  }
  return error.message;
}

/** Everything that person was part of needs loading again. */
function changed(person: string) {
  forgetProfile(person);
  window.dispatchEvent(new Event(FRIENDS_CHANGED_EVENT));
  window.dispatchEvent(new Event(POSTS_CHANGED_EVENT));
  messagesChanged();
}

export async function blockMember(person: string) {
  const { error } = await supabase.rpc("block_member", { person });
  if (error) throw new Error(blocksErrorMessage(error));
  changed(person);
}

export async function unblockMember(person: string) {
  const { error } = await supabase.rpc("unblock_member", { person });
  if (error) throw new Error(blocksErrorMessage(error));
  changed(person);
}

export async function myBlocks() {
  const { data, error } = await supabase.rpc("my_blocks");
  if (error) throw new Error(blocksErrorMessage(error));
  return (data ?? []) as BlockedMember[];
}
