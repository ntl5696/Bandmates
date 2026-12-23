"use client";

import { handleOf } from "../../lib/profiles";
import { useEffect, useMemo, useRef, useState } from "react";
import Avatar from "../Avatar";
import Icon from "../Icon";
import { blockedLanguageMessage, containsBlockedLanguage } from "../../lib/moderation";
import type { MiniProfile } from "./shared";

type PeoplePickerProps = {
  /** "new" starts a chat (one friend) or a group (two or more); "add" adds people to a group. */
  mode: "new" | "add";
  friends: MiniProfile[];
  /** People who can't be picked, such as those already in the group. */
  exclude?: string[];
  onCancel: () => void;
  /** Throw to show an error in the dialog. */
  onDone: (ids: string[], groupName: string) => Promise<void>;
};

export default function PeoplePicker({ mode, friends, exclude = [], onCancel, onDone }: PeoplePickerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [groupName, setGroupName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => { dialogRef.current?.showModal(); }, []);

  const available = useMemo(() => {
    const wanted = search.trim().toLowerCase();
    return friends
      .filter(friend => !exclude.includes(friend.id))
      .filter(friend => !wanted || `${handleOf(friend)} ${friend.name}`.toLowerCase().includes(wanted))
      .sort((a, b) => handleOf(a).localeCompare(handleOf(b)));
  }, [friends, exclude, search]);

  const isGroup = mode === "new" && picked.length >= 2;
  const nameFlagged = isGroup && containsBlockedLanguage(groupName);
  const toggle = (id: string) => setPicked(current => (current.includes(id) ? current.filter(item => item !== id) : [...current, id]));

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!picked.length || nameFlagged) return;
    setBusy(true);
    setError("");
    try {
      await onDone(picked, isGroup ? groupName : "");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Something went wrong. Please try again.");
      setBusy(false);
    }
  }

  const title = mode === "add" ? "Add people" : "New message";
  const action = mode === "add" ? `Add ${picked.length || ""}`.trim() : isGroup ? "Create group" : "Chat";

  return (
    <dialog ref={dialogRef} className="cropper people-picker" aria-labelledby="people-picker-title" onCancel={event => { event.preventDefault(); if (!busy) onCancel(); }}>
      <div className="cropper-head">
        <h2 id="people-picker-title">{title}</h2>
        <button type="button" className="icon-button" onClick={onCancel} disabled={busy} aria-label="Close" title="Close"><Icon name="x" /></button>
      </div>
      <form onSubmit={submit}>
        {mode === "new" && <p className="cropper-help">Pick one friend to chat, or two or more to start a group.</p>}
        {picked.length > 0 && (
          <div className="picked-row" aria-label="Picked">
            {picked.map(id => {
              const friend = friends.find(item => item.id === id);
              return friend && (
                <button type="button" key={id} className="chip chip-sm picked-chip" onClick={() => toggle(id)} aria-label={`Remove ${friend.name}`}>
                  {handleOf(friend)} <Icon name="x" size={12} />
                </button>
              );
            })}
          </div>
        )}
        {isGroup && (
          <label className="report-details">
            Group name <span className="optional-label">Optional</span>
            <input className="picker-input" maxLength={60} value={groupName} onChange={event => setGroupName(event.target.value)} placeholder="e.g. Saturday jam" aria-invalid={nameFlagged || undefined} />
            {nameFlagged && <span className="field-error" role="alert">{blockedLanguageMessage}</span>}
          </label>
        )}
        <label className="search-field picker-search">
          <Icon name="search" />
          <span className="visually-hidden">Search your friends</span>
          <input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search your friends" autoFocus />
        </label>
        <fieldset className="picker-list">
          <legend className="visually-hidden">Friends</legend>
          {available.length === 0 && (
            <p className="picker-empty">
              {friends.length === 0 ? "Add some friends first. You can message anyone you're friends with." : search.trim() ? "No friends match that name." : "Everyone you're friends with is already here."}
            </p>
          )}
          {available.map(friend => (
            <label key={friend.id} className="picker-option">
              <Avatar name={handleOf(friend)} seed={friend.id} src={friend.avatar_url} size="sm" />
              <span><strong>{handleOf(friend)}</strong><small>{friend.area}</small></span>
              <input type="checkbox" checked={picked.includes(friend.id)} onChange={() => toggle(friend.id)} />
            </label>
          ))}
        </fieldset>
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="cropper-actions">
          <button type="button" className="button button-ghost" onClick={onCancel} disabled={busy}>Cancel</button>
          <button className="button button-primary" disabled={busy || !picked.length || nameFlagged}>{busy ? "Working..." : action}</button>
        </div>
      </form>
    </dialog>
  );
}
