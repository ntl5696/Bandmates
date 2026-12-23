"use client";

import { useEffect, useState } from "react";
import { FRIENDS_CHANGED_EVENT } from "../lib/friends";
import { countPosts, POSTS_CHANGED_EVENT } from "../lib/posts";
import { supabase } from "../lib/supabase";

/** "12 posts · 34 friends" near the top of a profile, like Instagram. Each jumps to its section. */
export default function ProfileStats({ profileId }: { profileId: string }) {
  const [counts, setCounts] = useState<{ posts: number | null; friends: number | null }>({ posts: null, friends: null });

  useEffect(() => {
    let stale = false;
    const load = async () => {
      const [posts, friends] = await Promise.all([
        countPosts(profileId).catch(() => null),
        supabase.from("friendships").select("id", { count: "exact", head: true })
          .eq("status", "accepted").or(`requester_id.eq.${profileId},addressee_id.eq.${profileId}`)
          .then(({ count, error }) => (error ? null : count ?? 0)),
      ]);
      if (!stale) setCounts({ posts, friends });
    };
    void load();
    window.addEventListener(POSTS_CHANGED_EVENT, load);
    window.addEventListener(FRIENDS_CHANGED_EVENT, load);
    return () => {
      stale = true;
      window.removeEventListener(POSTS_CHANGED_EVENT, load);
      window.removeEventListener(FRIENDS_CHANGED_EVENT, load);
    };
  }, [profileId]);

  // Counts for features that aren't set up in the database yet are left out.
  const items = [
    counts.posts !== null && { href: "#posts", count: counts.posts, label: counts.posts === 1 ? "post" : "posts" },
    counts.friends !== null && { href: "#friends", count: counts.friends, label: counts.friends === 1 ? "friend" : "friends" },
  ].filter(Boolean) as { href: string; count: number; label: string }[];
  if (!items.length) return null;

  return (
    <ul className="profile-stats">
      {items.map(item => (
        <li key={item.href}><a href={item.href}><strong>{item.count.toLocaleString()}</strong> {item.label}</a></li>
      ))}
    </ul>
  );
}
