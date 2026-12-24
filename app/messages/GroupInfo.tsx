"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import Avatar from "../Avatar";
import Icon from "../Icon";
import PeoplePicker from "./PeoplePicker";
import { blockedLanguageMessage, containsBlockedLanguage } from "../../lib/moderation";
import { addGroupMembers, leaveGroup, removeGroupMember, renameGroup, setGroupAdmin, type Member } from "../../lib/messages";
import type { MiniProfile, ProfileMap } from "./shared";
import { handleOf, profileHref } from "../../lib/profiles";
import { useModal } from "../../lib/useModal";

type GroupInfoProps = {
  conversationId: string;
  name: string | null;
  me: string;
  members: Member[];
  profiles: ProfileMap;
  friends: MiniProfile[];
  onClose: () => void;
  onChanged: () => void;
  onLeft: () => void;
};

/** Group details: name, members, add people, leave. Admins can also remove people and choose admins. */
export default function GroupInfo({ conversationId, name, me, members, profiles, friends, onClose, onChanged, onLeft }: GroupInfoProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [draftName, setDraftName] = useState(name ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [adding, setAdding] = useState(false);
  const flagged = containsBlockedLanguage(draftName);

  useModal(dialogRef);

  async function run(action: () => Promise<void>, done: string) {
    setBusy(true);
    setError("");
    setNote("");
    try {
      await action();
      setNote(done);
      onChanged();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const amAdmin = members.some(member => member.user_id === me && member.role === "admin");
  const adminCount = members.filter(member => member.role === "admin").length;
  const nameOf = (id: string) => handleOf(profiles.get(id), "this person");

  // You first, then admins, then everyone else by name.
  const rank = (member: Member) => (member.user_id === me ? 0 : member.role === "admin" ? 1 : 2);
  const sorted = [...members].sort((a, b) => rank(a) - rank(b) || nameOf(a.user_id).localeCompare(nameOf(b.user_id)));

  return (
    <dialog ref={dialogRef} className="cropper group-info" aria-labelledby="group-info-title" onCancel={event => { event.preventDefault(); onClose(); }}>
      <div className="cropper-head">
        <h2 id="group-info-title">Group details</h2>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close" title="Close"><Icon name="x" /></button>
      </div>

      <form className="group-rename" onSubmit={event => { event.preventDefault(); if (!flagged) void run(() => renameGroup(conversationId, draftName), draftName.trim() ? "Group renamed." : "Group name removed."); }}>
        <label className="report-details">
          Group name
          <span className="group-rename-row">
            <input className="picker-input" maxLength={60} value={draftName} onChange={event => setDraftName(event.target.value)} placeholder="Name this group" aria-invalid={flagged || undefined} />
            <button className="button button-outline button-sm" disabled={busy || flagged || draftName.trim() === (name ?? "")}>Save</button>
          </span>
        </label>
        {flagged && <p className="field-error" role="alert">{blockedLanguageMessage}</p>}
      </form>

      <div className="group-members-heading">
        <h3>{members.length} {members.length === 1 ? "member" : "members"}</h3>
        <button type="button" className="button button-soft button-sm" onClick={() => setAdding(true)} disabled={busy}><Icon name="user-plus" size={16} /> Add people</button>
      </div>
      <ul className="group-members">
        {sorted.map(member => {
          const person = profiles.get(member.user_id);
          return (
            <li key={member.user_id}>
              <Avatar name={handleOf(person, "?")} seed={member.user_id} src={person?.avatar_url} size="sm" />
              {member.user_id === me
                ? <span><strong>You</strong>{member.role === "admin" && <small className="member-role">Admin</small>}</span>
                : <span><Link href={profileHref({ id: member.user_id, username: person?.username })} onClick={onClose}><strong>{handleOf(person, "Unavailable member")}</strong></Link><small>{member.role === "admin" ? <span className="member-role">Admin</span> : person?.area}</small></span>}
              {amAdmin && member.user_id !== me && (
                <span className="member-actions">
                  <button type="button" className="button button-ghost button-sm" disabled={busy}
                    onClick={() => void run(() => setGroupAdmin(conversationId, member.user_id, member.role !== "admin"), member.role === "admin" ? `${nameOf(member.user_id)} is no longer an admin.` : `${nameOf(member.user_id)} is now an admin.`)}>
                    {member.role === "admin" ? "Remove admin" : "Make admin"}
                  </button>
                  <button type="button" className="button button-ghost button-sm member-remove" disabled={busy} aria-label={`Remove ${nameOf(member.user_id)} from the group`}
                    onClick={() => { if (window.confirm(`Remove ${nameOf(member.user_id)} from the group? They won't see new messages.`)) void run(() => removeGroupMember(conversationId, member.user_id), `Removed ${nameOf(member.user_id)}.`); }}>
                    Remove
                  </button>
                </span>
              )}
              {amAdmin && member.user_id === me && adminCount > 1 && (
                <span className="member-actions">
                  <button type="button" className="button button-ghost button-sm" disabled={busy}
                    onClick={() => void run(() => setGroupAdmin(conversationId, me, false), "You're no longer an admin.")}>
                    Step down
                  </button>
                </span>
              )}
            </li>
          );
        })}
      </ul>

      <p className={error ? "field-error" : "form-note"} role={error ? "alert" : "status"} aria-live="polite">{error || note}</p>
      <div className="cropper-actions group-info-actions">
        <button type="button" className="button button-ghost group-leave" disabled={busy}
          onClick={() => { if (window.confirm("Leave this group? You won't get its messages anymore.")) void run(async () => { await leaveGroup(conversationId); onLeft(); }, "You left the group."); }}>
          <Icon name="logout" size={16} /> Leave group
        </button>
        <button type="button" className="button button-primary" onClick={onClose}>Done</button>
      </div>

      {adding && (
        <PeoplePicker
          mode="add"
          friends={friends}
          exclude={members.map(member => member.user_id)}
          onCancel={() => setAdding(false)}
          onDone={async ids => {
            await addGroupMembers(conversationId, ids);
            setAdding(false);
            setNote(`Added ${ids.length} ${ids.length === 1 ? "person" : "people"}.`);
            onChanged();
          }}
        />
      )}
    </dialog>
  );
}
