"use client";

import { handleOf, profileHref } from "../lib/profiles";
import Link from "next/link";
import { useEffect, useState } from "react";
import Avatar from "./Avatar";
import { supabase } from "../lib/supabase";
import { FRIENDS_CHANGED_EVENT, mutualFriendCounts } from "../lib/friends";
import type { Profile } from "../lib/profiles";

const SHOWN = 9;

type Loaded = { total: number; mutual: number; friends: Pick<Profile, "id" | "name" | "avatar_url">[] };

/** The "Friends" box on a profile: how many, how many you share, and a few of them. */
export default function ProfileFriends({ profileId, own }: { profileId: string; own: boolean }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let stale = false;
    async function load() {
      const { data, error } = await supabase.from("friendships").select("requester_id, addressee_id")
        .eq("status", "accepted").or(`requester_id.eq.${profileId},addressee_id.eq.${profileId}`);
      if (error) throw error;
      const ids = data.map(row => (row.requester_id === profileId ? row.addressee_id : row.requester_id));
      const [people, mutual] = await Promise.all([
        ids.length ? supabase.from("profiles").select("id, name, avatar_url").in("id", ids).order("name").limit(SHOWN) : Promise.resolve({ data: [], error: null }),
        own ? Promise.resolve(new Map<string, number>()) : mutualFriendCounts([profileId]),
      ]);
      if (people.error) throw people.error;
      if (!stale) setLoaded({ total: ids.length, mutual: mutual.get(profileId) ?? 0, friends: people.data ?? [] });
    }
    const run = () => { load().catch(() => { if (!stale) setFailed(true); }); };
    run();
    window.addEventListener(FRIENDS_CHANGED_EVENT, run);
    return () => { stale = true; window.removeEventListener(FRIENDS_CHANGED_EVENT, run); };
  }, [profileId, own]);

  // Friends may not be set up in the database yet; the rest of the profile still works.
  if (failed || !loaded) return null;

  return (
    <section className="panel profile-friends" id="friends">
      <div className="profile-friends-heading">
        <h2>Friends</h2>
        <span>
          {loaded.total} {loaded.total === 1 ? "friend" : "friends"}
          {loaded.mutual > 0 && ` · ${loaded.mutual} mutual`}
        </span>
        {own && <Link href="/friends">See all</Link>}
      </div>
      {loaded.friends.length === 0 ? (
        <p className="profile-friends-empty">{own ? "No friends yet. Find musicians near you on the Friends page." : "No friends yet."}</p>
      ) : (
        <ul className="profile-friends-grid">
          {loaded.friends.map(friend => (
            <li key={friend.id}>
              <Link href={profileHref(friend)}>
                <Avatar name={handleOf(friend)} seed={friend.id} src={friend.avatar_url} size="lg" />
                <span>{handleOf(friend)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
