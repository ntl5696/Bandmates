"use client";

import { useEffect, useRef, useState } from "react";
import Icon from "../Icon";
import PostTags, { splitTags } from "./PostTags";
import { blockedLanguageMessage, containsBlockedLanguage } from "../../lib/moderation";
import { CAPTION_LIMIT, MAX_TAGS, updatePost, type Post } from "../../lib/posts";

type EditPostProps = {
  post: Post;
  me: string;
  onCancel: () => void;
  onSaved: (changes: Pick<Post, "caption" | "tags" | "audio_title" | "edited_at">) => void;
};

/** Change a post's caption, tags, or song title. The photos, song file and video stay the same. */
export default function EditPost({ post, me, onCancel, onSaved }: EditPostProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [caption, setCaption] = useState(post.caption);
  const [title, setTitle] = useState(post.audio_title ?? "");
  const [instruments, setInstruments] = useState(() => splitTags(post.tags).instruments);
  const [genres, setGenres] = useState(() => splitTags(post.tags).genres);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => { dialogRef.current?.showModal(); }, []);

  const song = post.kind === "song";
  const tags = [...instruments, ...genres];
  const flagged = { caption: containsBlockedLanguage(caption), title: song && containsBlockedLanguage(title) };
  const changed = caption.trim() !== post.caption || (song && title.trim() !== post.audio_title)
    || tags.length !== post.tags.length || tags.some(tag => !post.tags.includes(tag));
  const canSave = changed && tags.length > 0 && tags.length <= MAX_TAGS && (!song || title.trim()) && !flagged.caption && !flagged.title && !saving;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setError("");
    try {
      onSaved(await updatePost(post.id, { caption, tags, ...(song ? { audio_title: title } : {}) }));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Couldn't save your changes.");
      setSaving(false);
    }
  }

  const close = () => { if (!saving) onCancel(); };

  return (
    <dialog ref={dialogRef} className="cropper post-composer" aria-labelledby="edit-post-title" onCancel={event => { event.preventDefault(); close(); }}>
      <div className="cropper-head">
        <h2 id="edit-post-title">Edit post</h2>
        <button type="button" className="icon-button" onClick={close} disabled={saving} aria-label="Close" title="Close"><Icon name="x" /></button>
      </div>
      <form onSubmit={submit}>
        <p className="cropper-help">
          You can change the words and tags. To use different {post.kind === "photo" ? "photos" : post.kind === "song" ? "audio" : "video"}, delete this post and share a new one.
        </p>
        {song && (
          <label className="report-details">
            Song title
            <input className="picker-input" maxLength={100} value={title} onChange={event => setTitle(event.target.value)} aria-invalid={flagged.title || undefined} required />
            {flagged.title && <span className="field-error" role="alert">{blockedLanguageMessage}</span>}
          </label>
        )}
        <label className="report-details">
          Caption <span className="optional-label">Optional</span>
          <textarea rows={4} maxLength={CAPTION_LIMIT} value={caption} onChange={event => setCaption(event.target.value)} aria-invalid={flagged.caption || undefined} />
          {flagged.caption ? <span className="field-error" role="alert">{blockedLanguageMessage}</span> : caption.length > CAPTION_LIMIT - 200 && <small>{caption.length}/{CAPTION_LIMIT}</small>}
        </label>
        <PostTags me={me} instruments={instruments} genres={genres} onInstruments={setInstruments} onGenres={setGenres} />
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="cropper-actions">
          <button type="button" className="button button-ghost" onClick={close} disabled={saving}>Cancel</button>
          <button className="button button-primary" disabled={!canSave}>{saving ? "Saving..." : "Save"}</button>
        </div>
      </form>
    </dialog>
  );
}
