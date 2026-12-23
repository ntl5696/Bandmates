"use client";

import { useEffect, useRef, useState } from "react";
import Icon from "./Icon";
import { blockedLanguageMessage, containsBlockedLanguage } from "../lib/moderation";
import { REQUEST_NOTE_LIMIT } from "../lib/friends";

type FriendRequestDialogProps = {
  name: string;
  onCancel: () => void;
  /** Sends the request. Throw to show an error in the dialog. */
  onSend: (note: string) => Promise<void>;
};

/** "Add friend" with an optional note. The note becomes the first message in your chat once they accept. */
export default function FriendRequestDialog({ name, onCancel, onSend }: FriendRequestDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const flagged = containsBlockedLanguage(note);

  useEffect(() => { dialogRef.current?.showModal(); }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (flagged) return;
    setSending(true);
    setError("");
    try {
      await onSend(note);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Couldn't send your request. Please try again.");
      setSending(false);
    }
  }

  return (
    <dialog ref={dialogRef} className="cropper report-dialog" aria-labelledby="friend-request-title" onCancel={event => { event.preventDefault(); if (!sending) onCancel(); }}>
      <div className="cropper-head">
        <h2 id="friend-request-title">Add {name} as a friend</h2>
        <button type="button" className="icon-button" onClick={onCancel} disabled={sending} aria-label="Close" title="Close"><Icon name="x" /></button>
      </div>
      <form onSubmit={submit}>
        <label className="report-details">
          Say hi <span className="optional-label">Optional</span>
          <textarea
            rows={3}
            maxLength={REQUEST_NOTE_LIMIT}
            value={note}
            autoFocus
            aria-invalid={flagged || undefined}
            aria-describedby="friend-note-hint"
            onChange={event => setNote(event.target.value)}
            placeholder={`What do you want to play with ${name.split(" ")[0]}?`}
          />
        </label>
        {flagged
          ? <p className="field-error" id="friend-note-hint" role="alert">{blockedLanguageMessage}</p>
          : <p className="cropper-help friend-note-hint" id="friend-note-hint">Only {name} can see this. If they accept, it becomes the first message in your chat.</p>}
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="cropper-actions">
          <button type="button" className="button button-ghost" onClick={onCancel} disabled={sending}>Cancel</button>
          <button className="button button-primary" disabled={sending || flagged}><Icon name="user-plus" size={16} /> {sending ? "Sending..." : "Send request"}</button>
        </div>
      </form>
    </dialog>
  );
}
