"use client";

import { useEffect, useState } from "react";
import { securityErrorMessage } from "../../lib/security";
import { supabase } from "../../lib/supabase";

const CHOICES = [
  { value: "everyone", label: "Everyone" },
  { value: "friends_of_friends", label: "Friends of friends" },
  { value: "nobody", label: "Nobody" },
];

/** Who can send you friend requests. Only friends can message you, so this also limits messages. */
export default function FriendRequestSetting({ userId }: { userId: string }) {
  const [choice, setChoice] = useState("");
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);

  useEffect(() => {
    let stale = false;
    supabase.from("profiles").select("friend_requests").eq("id", userId).maybeSingle().then(({ data, error }) => {
      if (stale) return;
      if (error) setNote({ text: securityErrorMessage(error), error: true });
      else setChoice(data?.friend_requests ?? "everyone");
    });
    return () => { stale = true; };
  }, [userId]);

  async function change(value: string) {
    const before = choice;
    setChoice(value);
    setNote(null);
    const { error } = await supabase.from("profiles").update({ friend_requests: value }).eq("id", userId);
    if (error) { setChoice(before); setNote({ text: securityErrorMessage(error), error: true }); return; }
    setNote({ text: "Saved." });
  }

  return (
    <div className="security-group">
      <label className="settings-select">
        <span><strong>Who can send you friend requests</strong><small>Only friends can message you, so this also limits who can start a chat.</small></span>
        <select value={choice} disabled={!choice} onChange={event => void change(event.target.value)}>
          {!choice && <option value="">...</option>}
          {CHOICES.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>
      </label>
      <p className={note?.error ? "settings-error" : "settings-status settings-done"} role={note?.error ? "alert" : "status"}>{note?.text}</p>
    </div>
  );
}
