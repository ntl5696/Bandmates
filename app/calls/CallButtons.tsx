"use client";

import Icon from "../Icon";
import { useCalls } from "./CallProvider";

/** The phone and camera buttons at the top of a chat, or Join when a call is already going on. */
export default function CallButtons({ conversationId, isGroup }: { conversationId: string; isGroup: boolean }) {
  const { call, active, currentChat } = useCalls();
  if (currentChat === conversationId) return null;
  const going = active.get(conversationId);
  if (going) {
    return <button type="button" className="button button-primary button-sm call-join" onClick={() => call(conversationId, isGroup, going.kind)}><Icon name={going.kind === "video" ? "video" : "phone"} size={16} /> Join call</button>;
  }
  return (
    <>
      <button type="button" className="icon-button" onClick={() => call(conversationId, isGroup, "audio")} aria-label="Start a voice call" title="Voice call"><Icon name="phone" /></button>
      <button type="button" className="icon-button" onClick={() => call(conversationId, isGroup, "video")} aria-label="Start a video call" title="Video call"><Icon name="video" /></button>
    </>
  );
}
