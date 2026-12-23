"use client";

import { useEffect, useRef, useState } from "react";
import Icon from "../Icon";
import { reportPost, reportReasons } from "../../lib/posts";

/** The report form for a post, opened from its menu. */
export default function ReportPost({ postId, authorName, onClose }: { postId: string; authorName: string; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => { dialogRef.current?.showModal(); }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reason) return setError("Please choose a reason.");
    setSending(true);
    setError("");
    try {
      await reportPost(postId, reason, details);
      setSent(true);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Couldn't send your report.");
    } finally {
      setSending(false);
    }
  }

  return (
    <dialog ref={dialogRef} className="cropper report-dialog" aria-labelledby="report-post-title" onCancel={event => { event.preventDefault(); onClose(); }}>
      <div className="cropper-head">
        <h2 id="report-post-title">Report this post</h2>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close" title="Close"><Icon name="x" /></button>
      </div>
      {sent ? (
        <>
          <p className="cropper-help" role="status">Thanks for letting us know. We&apos;ll take a look.</p>
          <div className="cropper-actions"><button type="button" className="button button-primary" onClick={onClose}>Done</button></div>
        </>
      ) : (
        <form onSubmit={submit}>
          <p className="cropper-help">Reports are private. {authorName} won&apos;t see who reported it.</p>
          <fieldset className="report-reasons">
            <legend className="visually-hidden">Reason</legend>
            {reportReasons.map(option => (
              <label key={option.value} className="settings-choice report-choice">
                <input type="radio" name="post-report-reason" value={option.value} checked={reason === option.value} onChange={() => setReason(option.value)} />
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
            <button type="button" className="button button-ghost" onClick={onClose} disabled={sending}>Cancel</button>
            <button className="button button-primary" disabled={sending}>{sending ? "Sending..." : "Send report"}</button>
          </div>
        </form>
      )}
    </dialog>
  );
}
