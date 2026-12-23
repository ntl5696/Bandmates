"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import FriendRequestDialog from "./FriendRequestDialog";
import Icon from "./Icon";
import {
  acceptFriendRequest, friendStateOf, friendshipWith, removeFriendship, sendFriendRequest, type Friendship,
} from "../lib/friends";

type FriendButtonProps = { me: string; profileId: string; profileName: string; onChange?: () => void };

/** Add friend / Requested / Confirm or Delete / Friends, for someone's profile page. */
export default function FriendButton({ me, profileId, profileName, onChange }: FriendButtonProps) {
  const [friendship, setFriendship] = useState<Friendship | undefined>();
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let stale = false;
    friendshipWith(me, profileId)
      .then(found => { if (!stale) { setFriendship(found); setLoaded(true); } })
      .catch(problem => { if (!stale) { setError(problem.message); setLoaded(true); } });
    return () => { stale = true; };
  }, [me, profileId]);

  // Close the Friends menu when clicking elsewhere or pressing Escape.
  useEffect(() => {
    if (!menuOpen) return;
    const onPointer = (event: PointerEvent) => { if (!menu.current?.contains(event.target as Node)) setMenuOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setMenuOpen(false); };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onPointer); document.removeEventListener("keydown", onKey); };
  }, [menuOpen]);

  async function act(action: () => Promise<Friendship | undefined>) {
    setBusy(true);
    setError("");
    setMenuOpen(false);
    try {
      setFriendship(await action());
      onChange?.();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const remove = (current: Friendship) => act(async () => { await removeFriendship(current.id); return undefined; });

  if (!loaded) return <span className="button button-outline button-sm friend-button-placeholder" aria-hidden="true">Friends</span>;

  const state = friendStateOf(friendship, me);
  return (
    <div className="friend-button" ref={menu}>
      {state === "none" && (
        <button type="button" className="button button-primary button-sm" disabled={busy} onClick={() => setAsking(true)}>
          <Icon name="user-plus" size={16} /> Add friend
        </button>
      )}
      {asking && (
        <FriendRequestDialog
          name={profileName}
          onCancel={() => setAsking(false)}
          onSend={async note => {
            // Errors show inside the dialog, so this doesn't go through act().
            const sent = await sendFriendRequest(profileId, note);
            setFriendship(sent);
            setAsking(false);
            onChange?.();
          }}
        />
      )}
      {state === "sent" && friendship && (
        <button type="button" className="button button-outline button-sm" disabled={busy} onClick={() => remove(friendship)} aria-label={`Cancel your friend request to ${profileName}`}>
          <Icon name="check" size={16} /> Requested
        </button>
      )}
      {state === "received" && friendship && (
        <>
          <button type="button" className="button button-primary button-sm" disabled={busy} onClick={() => act(() => acceptFriendRequest(friendship.id))} aria-label={`Confirm ${profileName}'s friend request`}>Confirm request</button>
          <button type="button" className="button button-outline button-sm" disabled={busy} onClick={() => remove(friendship)} aria-label={`Delete ${profileName}'s friend request`}>Delete</button>
        </>
      )}
      {state === "friends" && friendship && (
        <>
          <button type="button" className="button button-outline button-sm" disabled={busy} aria-expanded={menuOpen} onClick={() => setMenuOpen(open => !open)}>
            <Icon name="users" size={16} /> Friends
          </button>
          <Link className="button button-primary button-sm" href={`/messages?with=${profileId}`}><Icon name="message" size={16} /> Message</Link>
          {menuOpen && (
            <div className="friend-menu">
              <button type="button" onClick={() => { if (window.confirm(`Unfriend ${profileName}?`)) void remove(friendship); }}>
                <Icon name="x" size={16} /> Unfriend
              </button>
            </div>
          )}
        </>
      )}
      {error && <span className="field-error friend-button-error" role="alert">{error}</span>}
    </div>
  );
}
