"use client";

import { useEffect, useState } from "react";
import { loadConversation } from "../../lib/messages";
import { getProfiles, type MiniProfile } from "../../lib/profile-cache";
import { chatTitle } from "../messages/shared";

export type CallChat = { kind: "direct" | "group"; title: string; others: string[]; people: Map<string, MiniProfile> };

/** The name of the chat a call is in, and who's in it. */
export function useCallChat(conversationId: string, me: string) {
  const [chat, setChat] = useState<CallChat | null>(null);
  useEffect(() => {
    let stale = false;
    (async () => {
      const { conversation, members } = await loadConversation(conversationId);
      if (!conversation) return;
      const people = await getProfiles(members.map(member => member.user_id));
      const others = members.map(member => member.user_id).filter(id => id !== me);
      if (!stale) setChat({ kind: conversation.kind, title: chatTitle(conversation.kind, conversation.name, others, people), others, people });
    })().catch(error => console.error("Could not load the chat for a call:", error));
    return () => { stale = true; };
  }, [conversationId, me]);
  return chat;
}
