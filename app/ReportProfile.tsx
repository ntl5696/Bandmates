"use client";

import { useRef, useState } from "react";
import Icon from "./Icon";
import { supabase } from "../lib/supabase";
import { useModal } from "../lib/useModal";

const reasons = [
  { value: "inappropriate_photo", label: "Inappropriate picture or banner" },
  { value: "offensive_text", label: "Offensive name or text" },
  { value: "spam_or_fake", label: "Spam or fake profile" },
  { value: "impersonation", label: "Pretending to be someone else" },
  { value: "other", label: "Something else" },
] as const;

/** "Report" button and form for someone else's profile. */
export default function ReportProfile({ profileId, profileName }: { profileId: string; profileName: string }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<string>("");
  const [details, setDetails] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  useModal(dialogRef, open);

  function close() {
    setOpen(false);
    setError("");
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reason) {
      setError("Please choose a reason.");
      return;
    }
    setSending(true);
    setError("");
    const { error: insertError } = await supabase.from("profile_reports").insert({ profile_id: profileId, reason, details: details.trim() });
    setSending(false);
    if (insertError) {
      // 23505 = the one-open-report-per-profile rule.
      if (insertError.code === "23505") setSent(true);
      else if (insertError.code === "23514") setError("That reason isn't set up yet. Please choose \"Spam or fake profile\" instead.");
      else setError(/relation .* does not exist|profile_reports/.test(insertError.message)
        ? "Reporting isn't set up yet. Please try again later."
        : `Couldn't send your report: ${insertError.message}`);
      return;
    }
    setSent(true);
  }

  return (
    <>
      <button type="button" className="button button-ghost button-sm report-button" onClick={() => setOpen(true)}>
        <Icon name="flag" size={16} /> Report
      </button>
      {open && (
        <dialog ref={dialogRef} className="cropper report-dialog" aria-labelledby="report-title" onCancel={event => { event.preventDefault(); close(); }}>
          <div className="cropper-head">
            <h2 id="report-title">Report {profileName}</h2>
            <button type="button" className="icon-button" onClick={close} aria-label="Close" title="Close"><Icon name="x" /></button>
          </div>
          {sent ? (
            <>
              <p className="cropper-help" role="status">Thanks for letting us know. We&apos;ll review this profile.</p>
              <div className="cropper-actions"><button type="button" className="button button-primary" onClick={close}>Done</button></div>
            </>
          ) : (
            <form onSubmit={submit}>
              <p className="cropper-help">Reports are private. {profileName} won&apos;t see who reported them.</p>
              <fieldset className="report-reasons">
                <legend className="visually-hidden">Reason</legend>
                {reasons.map(option => (
                  <label key={option.value} className="settings-choice report-choice">
                    <input type="radio" name="report-reason" value={option.value} checked={reason === option.value} onChange={() => setReason(option.value)} />
                    <span><strong>{option.label}</strong></span>
                  </label>
                ))}
              </fieldset>
              <label className="report-details">
                Anything else we should know? <span className="optional-label">Optional</span>
                <textarea rows={3} maxLength={500} value={details} onChange={event => setDetails(event.target.value)} />
              </label>
              {error && <p className="field-error" role="alert">{error}</p>}
              <div className="cropper-actions">
                <button type="button" className="button button-ghost" onClick={close} disabled={sending}>Cancel</button>
                <button className="button button-primary" disabled={sending}>{sending ? "Sending..." : "Send report"}</button>
              </div>
            </form>
          )}
        </dialog>
      )}
    </>
  );
}
