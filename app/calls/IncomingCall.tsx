"use client";

import { useEffect, useRef } from "react";
import Icon from "../Icon";
import { ChatAvatar } from "../messages/shared";
import type { ActiveCall, CallKind } from "../../lib/calls";
import { isMuted, loadMutes } from "../../lib/chat-mutes";
import { canPlaySound, playRing } from "../../lib/instrument-sounds";
import { handleOf } from "../../lib/profiles";
import { useModal } from "../../lib/useModal";
import { useCallChat } from "./useCallChat";

const RING_EVERY_MS = 2200;

type IncomingCallProps = {
  call: ActiveCall;
  me: string;
  /** Already on another call, which answering would end. */
  busy: boolean;
  onAnswer: (kind: CallKind) => void;
  onDecline: () => void;
  /** Stops the ringing here only. */
  onIgnore: () => void;
};

export default function IncomingCall({ call, me, busy, onAnswer, onDecline, onIgnore }: IncomingCallProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const chat = useCallChat(call.conversation_id, me);
  useModal(dialog);
  // Not on a button: someone typing when it rings shouldn't answer or decline by accident.
  useEffect(() => { heading.current?.focus(); }, []);

  // Rings in one tab only, and not at all in muted chats.
  useEffect(() => {
    const stop = new AbortController();
    let timer: ReturnType<typeof setInterval> | undefined;
    const ring = () => { if (canPlaySound()) playRing(true); };
    const start = () => { ring(); timer = setInterval(ring, RING_EVERY_MS); };
    (async () => {
      const mutes = await loadMutes().catch(() => null);
      if (stop.signal.aborted || isMuted(mutes?.get(call.conversation_id))) return;
      if (!navigator.locks) { start(); return; }
      await navigator.locks.request(`bandmates-ring:${call.id}`, { signal: stop.signal }, () => {
        start();
        return new Promise<void>(done => stop.signal.addEventListener("abort", () => done()));
      });
    })().catch(() => { /* Answered or stopped before it was this tab's turn. */ });
    return () => { stop.abort(); clearInterval(timer); };
  }, [call.id, call.conversation_id]);

  const caller = handleOf(chat?.people.get(call.started_by ?? ""), "Someone");
  const isGroup = call.is_group;
  const what = call.kind === "video" ? "video call" : "call";

  return (
    <dialog ref={dialog} className="incoming-call" aria-labelledby="incoming-title" aria-describedby="incoming-text" onCancel={event => { event.preventDefault(); onIgnore(); }}>
      <button type="button" className="icon-button incoming-ignore" onClick={onIgnore} aria-label="Stop ringing without declining" title="Stop ringing"><Icon name="x" size={16} /></button>
      <span className="incoming-picture"><ChatAvatar kind={isGroup ? "group" : "direct"} memberIds={chat?.others ?? []} profiles={chat?.people ?? new Map()} /></span>
      <h2 id="incoming-title" ref={heading} tabIndex={-1}>{isGroup ? chat?.title ?? "Group call" : caller}</h2>
      <p id="incoming-text">{isGroup ? `${caller} started a ${what}` : `Incoming ${what}`}{busy && ". Answering ends the call you're on."}</p>
      <div className="incoming-actions">
        <button type="button" className="call-control call-hangup" onClick={onDecline}><Icon name="phone-off" size={22} /><span>Decline</span></button>
        <button type="button" className="call-control call-answer" onClick={() => onAnswer("audio")}><Icon name="phone" size={22} /><span>{call.kind === "video" ? "Audio only" : "Answer"}</span></button>
        {call.kind === "video" && <button type="button" className="call-control call-answer" onClick={() => onAnswer("video")}><Icon name="video" size={22} /><span>Video</span></button>}
      </div>
    </dialog>
  );
}
