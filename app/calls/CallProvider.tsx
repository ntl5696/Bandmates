"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CallSession, type CallView } from "../../lib/call-session";
import { activeCalls, declineCall, RING_MS, type ActiveCall, type CallKind } from "../../lib/calls";
import { supabase } from "../../lib/supabase";
import { useUser } from "../../lib/useUser";
import CallWindow from "./CallWindow";
import IncomingCall from "./IncomingCall";

type Current = { key: string; conversationId: string; kind: CallKind; view: CallView | null };

type CallsValue = {
  /** Starts a call in a chat, or joins the one going on there. */
  call: (conversationId: string, isGroup: boolean, kind: CallKind) => void;
  /** Calls going on in your chats, by chat id. */
  active: Map<string, ActiveCall>;
  /** The chat you're on a call in, if any. */
  currentChat: string | null;
};

const CallsContext = createContext<CallsValue | null>(null);

export function useCalls() {
  const value = useContext(CallsContext);
  if (!value) throw new Error("useCalls must be used within CallProvider.");
  return value;
}

/** Rings for incoming calls on every page, and keeps a call going while you move around the site. */
export default function CallProvider({ children }: { children: ReactNode }) {
  const userId = useUser()?.id;
  const [calls, setCalls] = useState<ActiveCall[]>([]);
  const [current, setCurrent] = useState<Current | null>(null);
  // Calls you've answered, declined or let ring out here.
  const [handled, setHandled] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState("");
  const session = useRef<CallSession | null>(null);

  const refresh = useCallback(() => {
    activeCalls().then(setCalls, error => console.error("Could not check for calls:", error));
  }, []);

  useEffect(() => {
    if (!userId) return;
    refresh();
    const channel = supabase.channel(`calls:${userId}:${crypto.randomUUID()}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "calls" }, refresh)
      // Answered or declined on another device: stop ringing here.
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "call_participants", filter: `user_id=eq.${userId}` }, refresh)
      .subscribe(status => { if (status === "SUBSCRIBED") refresh(); });
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      void supabase.removeChannel(channel);
      document.removeEventListener("visibilitychange", onVisible);
      // Signed out, or someone else signed in.
      session.current?.hangUp();
      setCalls([]);
    };
  }, [userId, refresh]);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), 7000);
    return () => clearTimeout(timer);
  }, [message]);

  const begin = useCallback((conversationId: string, isGroup: boolean, kind: CallKind, callId?: string) => {
    session.current?.hangUp();
    setMessage("");
    const key = crypto.randomUUID();
    setCurrent({ key, conversationId, kind, view: null });
    const finish = (text: string) => {
      if (session.current === next) session.current = null;
      setCurrent(now => (now?.key === key ? null : now));
      setMessage(text);
      refresh();
    };
    const next = new CallSession({
      conversationId, isGroup, kind, callId,
      onChange: view => setCurrent(now => (now?.key === key ? { ...now, view } : now)),
      onEnd: finish,
    });
    session.current = next;
    next.begin().catch(error => finish(error instanceof Error ? error.message : "Couldn't start the call. Please try again."));
  }, [refresh]);

  const dismiss = useCallback((id: string) => setHandled(before => new Set(before).add(id)), []);
  const currentChat = current?.conversationId ?? null;
  const incoming = calls.find(item => item.ringing && !handled.has(item.id) && item.conversation_id !== currentChat);
  const incomingId = incoming?.id;

  // Stop ringing when the caller gives up, even if we don't hear about it.
  useEffect(() => {
    if (!incomingId) return;
    const timer = setTimeout(() => dismiss(incomingId), RING_MS);
    return () => clearTimeout(timer);
  }, [incomingId, dismiss]);

  const value = useMemo<CallsValue>(() => ({
    active: new Map(calls.map(item => [item.conversation_id, item])),
    currentChat,
    call: (conversationId, isGroup, kind) => { if (conversationId !== currentChat) begin(conversationId, isGroup, kind); },
  }), [calls, currentChat, begin]);

  return (
    <CallsContext.Provider value={value}>
      {children}
      {userId && current && (
        <CallWindow
          key={current.key}
          conversationId={current.conversationId}
          me={userId}
          view={current.view}
          onMic={() => session.current?.toggleMic()}
          onCamera={() => void session.current?.toggleCamera()}
          onFlip={() => void session.current?.flipCamera()}
          onHangUp={() => session.current?.hangUp()}
        />
      )}
      {userId && incoming && (
        <IncomingCall
          key={incoming.id}
          call={incoming}
          me={userId}
          busy={current !== null}
          onAnswer={kind => { dismiss(incoming.id); begin(incoming.conversation_id, incoming.is_group, kind, incoming.id); }}
          onDecline={() => { dismiss(incoming.id); declineCall(incoming.id).catch(error => console.error("Could not decline the call:", error)); }}
          onIgnore={() => dismiss(incoming.id)}
        />
      )}
      <div className="call-message" role="status" aria-live="polite">{message && <p>{message}</p>}</div>
    </CallsContext.Provider>
  );
}
