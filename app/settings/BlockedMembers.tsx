"use client";

import { useEffect, useState } from "react";
import Avatar from "../Avatar";
import { myBlocks, unblockMember, type BlockedMember } from "../../lib/blocks";
import { handleOf } from "../../lib/profiles";

/** Everyone you've blocked, with a way to unblock them. */
export default function BlockedMembers() {
  const [people, setPeople] = useState<BlockedMember[] | null>(null);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);

  useEffect(() => {
    let stale = false;
    myBlocks().then(list => { if (!stale) { setPeople(list); setNote(null); } }, problem => { if (!stale) setNote({ text: problem.message, error: true }); });
    return () => { stale = true; };
  }, []);

  async function unblock(person: BlockedMember) {
    const name = handleOf(person, "this member");
    if (!window.confirm(`Unblock ${name}? They'll be able to find you and send you friend requests again.`)) return;
    setBusy(person.id);
    setNote(null);
    try {
      await unblockMember(person.id);
      setPeople(current => current?.filter(item => item.id !== person.id) ?? null);
      setNote({ text: `Unblocked ${name}.` });
    } catch (problem) {
      setNote({ text: problem instanceof Error ? problem.message : "Please try again.", error: true });
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="security-group" id="blocked">
      <h3 className="blocked-heading">Blocked members</h3>
      {people?.length === 0 && <p className="settings-help">You haven&apos;t blocked anyone. To block someone, open their profile and choose Block.</p>}
      {people && people.length > 0 && (
        <ul className="security-list blocked-list">
          {people.map(person => (
            <li key={person.id}>
              <Avatar name={handleOf(person, "?")} seed={person.id} src={person.avatar_url} size="sm" />
              <span><strong>{handleOf(person, "Deleted profile")}</strong>{person.username && person.name && <small>{person.name}</small>}</span>
              <button type="button" className="button button-outline button-sm" disabled={Boolean(busy)} onClick={() => void unblock(person)} aria-label={`Unblock ${handleOf(person, "this member")}`}>{busy === person.id ? "Unblocking..." : "Unblock"}</button>
            </li>
          ))}
        </ul>
      )}
      <p className={note?.error ? "settings-error" : "settings-status settings-done"} role={note?.error ? "alert" : "status"}>{note?.text}</p>
    </div>
  );
}
