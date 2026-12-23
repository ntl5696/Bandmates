"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Icon from "../Icon";
import PostCard from "./PostCard";
import { getProfiles, type MiniProfile } from "../../lib/profile-cache";
import { loadPosts, type Post } from "../../lib/posts";
import { useUser } from "../../lib/useUser";

/** One post on its own page, with all its comments. */
export default function PostView({ id }: { id: string }) {
  const user = useUser();
  const router = useRouter();
  const [post, setPost] = useState<Post | null>(null);
  const [author, setAuthor] = useState<MiniProfile | undefined>();
  const [status, setStatus] = useState<"loading" | "ready" | "missing" | { error: string }>("loading");

  useEffect(() => {
    if (!user) return;
    let stale = false;
    loadPosts({ post: id, limit: 1 })
      .then(async ([found]) => {
        if (stale) return;
        if (!found) return setStatus("missing");
        const people = await getProfiles([found.author_id]);
        if (stale) return;
        setPost(found);
        setAuthor(people.get(found.author_id));
        setStatus("ready");
      })
      .catch(error => { if (!stale) setStatus({ error: error instanceof Error ? error.message : "Couldn't load this post." }); });
    return () => { stale = true; };
  }, [id, user]);

  if (user === null) {
    return <section className="gated-state"><span className="badge"><Icon name="music" size={14} /> Shared on Bandmates</span><h1>See what they <span>made.</span></h1><p>Sign in to see this post.</p><Link className="button button-primary" href="/login">Sign in to continue <Icon name="arrow-right" /></Link></section>;
  }
  if (user === undefined || status === "loading") return <p className="page-loading" role="status">Loading post...</p>;
  if (status === "missing") return <section className="empty-state not-found"><span className="empty-icon" aria-hidden="true"><Icon name="music" size={22} /></span><h1>This post isn&apos;t available.</h1><p>It may have been deleted, or it&apos;s from a private account you&apos;re not friends with.</p><Link className="button button-primary button-sm" href="/feed">Back to the feed</Link></section>;
  if (typeof status === "object" || !post) return <p className="error-state" role="alert">Couldn&apos;t load this post: {typeof status === "object" ? status.error : ""}</p>;

  return (
    <section className="feed-page post-page">
      <div className="feed-column">
        <Link className="back-link" href="/feed"><Icon name="arrow-left" size={16} /> Feed</Link>
        <PostCard post={post} author={author} me={user.id} expanded onDeleted={() => router.push("/feed")} />
      </div>
    </section>
  );
}
