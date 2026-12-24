"use client";

import { useEffect, useState } from "react";
import Avatar from "../Avatar";
import { friendshipErrorMessage, mutualNote, nearbyNote, removeFriendship, sendFriendRequest, usesMiles, type NearbyProfile } from "../../lib/friends";
import { handleOf, realNameOf } from "../../lib/profiles";
import { supabase } from "../../lib/supabase";

const SHOWN = 12;

/** Musicians nearby to add as friends, closest first, like Instagram's "Follow people" step. */
export default function PeopleStep({ area }: { area: string }) {
  const [people, setPeople] = useState<NearbyProfile[] | null>(null);
  // The request sent to each person, so it can be cancelled.
  const [requests, setRequests] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let stale = false;
    supabase.rpc("nearby_musicians", { result_limit: SHOWN, result_offset: 0 }).then(({ data, error: problem }) => {
      if (stale) return;
      if (problem) setError(friendshipErrorMessage(problem));
      setPeople((data ?? []) as NearbyProfile[]);
    });
    return () => { stale = true; };
  }, []);

  async function toggle(person: string) {
    setBusy(person);
    setError("");
    try {
      const sent = requests[person];
      if (sent) await removeFriendship(sent);
      const next = sent ? "" : (await sendFriendRequest(person)).id;
      setRequests(current => ({ ...current, [person]: next }));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Something went wrong. Please try again.");
    } finally {
      setBusy("");
    }
  }

  if (!people) return <p className="settings-status" role="status">Finding musicians near you...</p>;

  return (
    <>
      {people.length > 0 ? (
        <ul className="welcome-people">
          {people.map(person => {
            const requested = Boolean(requests[person.id]);
            const details = [realNameOf(person), person.instruments.slice(0, 2).join(", "), nearbyNote(person, usesMiles(area)), mutualNote(person.mutual_count)];
            return (
              <li key={person.id}>
                <Avatar name={handleOf(person)} seed={person.id} src={person.avatar_url} />
                <span><strong>{handleOf(person)}</strong><small>{details.filter(Boolean).join(" · ")}</small></span>
                <button type="button" className={`button button-sm ${requested ? "button-outline" : "button-primary"}`} disabled={busy !== ""} onClick={() => void toggle(person.id)} aria-label={requested ? `Cancel your friend request to ${handleOf(person)}` : `Add ${handleOf(person)} as a friend`}>{requested ? "Requested" : "Add"}</button>
              </li>
            );
          })}
        </ul>
      ) : !error && <p className="settings-help">You&apos;re one of the first musicians here. Check the Friends page later as more people join.</p>}
      {error && <p className="field-error" role="alert">{error}</p>}
    </>
  );
}
