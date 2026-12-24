"use client";

import { useEffect, useRef, useState } from "react";
import Icon from "../Icon";
import { isMuted, muteChat, unmuteChat } from "../../lib/chat-mutes";

const CHOICES: { label: string; hours: number | null }[] = [
  { label: "For 1 hour", hours: 1 },
  { label: "For 8 hours", hours: 8 },
  { label: "For 24 hours", hours: 24 },
  { label: "Until I turn it back on", hours: null },
];

type MuteMenuProps = {
  conversationId: string;
  me: string;
  /** When the mute ends; `null` for no end, `undefined` when not muted. */
  mutedUntil: string | null | undefined;
  onChange: (conversationId: string, until: string | null | undefined) => void;
};

/** The bell at the top of a chat: mute it for a while, or turn it back on. */
export default function MuteMenu({ conversationId, me, mutedUntil, onChange }: MuteMenuProps) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const menu = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const muted = isMuted(mutedUntil);

  // Close when clicking elsewhere or pressing Escape.
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => { if (!menu.current?.contains(event.target as Node)) setOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") { setOpen(false); button.current?.focus(); } };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onPointer); document.removeEventListener("keydown", onKey); };
  }, [open]);

  async function change(action: () => Promise<string | null | undefined>) {
    setBusy(true);
    setError("");
    try {
      onChange(conversationId, await action());
      setOpen(false);
      button.current?.focus();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const label = muted ? "Muted. Change notifications" : "Mute this chat";
  return (
    <div className="mute-menu" ref={menu}>
      <button ref={button} type="button" className="icon-button" aria-expanded={open} aria-label={label} title={label} onClick={() => { setOpen(!open); setError(""); }}>
        <Icon name={muted ? "bell-off" : "bell"} />
      </button>
      {open && (
        <div className="friend-menu">
          <p>{!muted ? "Mute this chat" : mutedUntil ? `Muted until ${new Date(mutedUntil).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}` : "Muted until you turn it back on"}</p>
          {muted
            ? <button type="button" disabled={busy} onClick={() => void change(async () => { await unmuteChat(conversationId, me); return undefined; })}><Icon name="bell" size={16} /> Unmute</button>
            : CHOICES.map(choice => <button key={choice.label} type="button" disabled={busy} onClick={() => void change(() => muteChat(conversationId, me, choice.hours))}>{choice.label}</button>)}
          {error && <p className="field-error" role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
}
