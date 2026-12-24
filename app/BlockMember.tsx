"use client";

import { useRef, useState } from "react";
import Icon from "./Icon";
import { blockMember } from "../lib/blocks";
import { useModal } from "../lib/useModal";

/** "Block" button for someone's profile, explaining what it does before doing it. */
export default function BlockMember({ profileId, profileName, onBlocked }: { profileId: string; profileName: string; onBlocked: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useModal(dialogRef, open);

  function close() {
    setOpen(false);
    setError("");
  }

  async function block() {
    setBusy(true);
    setError("");
    try {
      await blockMember(profileId);
      onBlocked();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Something went wrong. Please try again.");
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="button button-ghost button-sm report-button" onClick={() => setOpen(true)}><Icon name="block" size={16} /> Block</button>
      {open && (
        <dialog ref={dialogRef} className="cropper report-dialog" aria-labelledby="block-title" onCancel={event => { event.preventDefault(); if (!busy) close(); }}>
          <div className="cropper-head">
            <h2 id="block-title">Block {profileName}?</h2>
            <button type="button" className="icon-button" onClick={close} disabled={busy} aria-label="Close" title="Close"><Icon name="x" /></button>
          </div>
          <ul className="block-effects">
            <li>You won&apos;t see each other&apos;s profile, posts, likes or comments.</li>
            <li>They can&apos;t message you, call you or send you friend requests. If you&apos;re friends, that ends.</li>
            <li>In groups you&apos;re both in, you won&apos;t see each other&apos;s messages or join the same calls.</li>
          </ul>
          <p className="cropper-help">They won&apos;t be told. You can unblock them in Settings, under Privacy.</p>
          {error && <p className="field-error" role="alert">{error}</p>}
          <div className="cropper-actions">
            <button type="button" className="button button-ghost" onClick={close} disabled={busy}>Cancel</button>
            <button type="button" className="button button-primary" onClick={() => void block()} disabled={busy}>{busy ? "Blocking..." : "Block"}</button>
          </div>
        </dialog>
      )}
    </>
  );
}
