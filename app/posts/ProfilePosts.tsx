"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { toneFor } from "../Avatar";
import Icon from "../Icon";
import PostComposer from "./PostComposer";
import { isProfileImageUrl } from "../../lib/profile-image-url";
import { friendshipWith } from "../../lib/friends";
import { loadPosts, POSTS_CHANGED_EVENT, type Post } from "../../lib/posts";

const PAGE = 24;

/** A grid of someone's posts on their profile, newest first, like an Instagram profile. */
export default function ProfilePosts({ authorId, me, name, isPrivate = false }: { authorId: string; me: string; name: string; isPrivate?: boolean }) {
  const [posts, setPosts] = useState<Post[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "failed" | "private">("loading");
  const [hasMore, setHasMore] = useState(false);
  const [composing, setComposing] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const own = authorId === me;

  useEffect(() => {
    let stale = false;
    // A private account's posts are only for their friends (the database enforces this too).
    const allowed = !isPrivate || authorId === me
      ? Promise.resolve(true)
      : friendshipWith(me, authorId).then(friendship => friendship?.status === "accepted", () => false);
    allowed.then(async ok => {
      if (stale) return;
      if (!ok) { setStatus("private"); return; }
      const list = await loadPosts({ author: authorId, limit: PAGE });
      if (!stale) { setPosts(list); setHasMore(list.length === PAGE); setStatus("ready"); }
    }).catch(() => { if (!stale) setStatus("failed"); });
    return () => { stale = true; };
  }, [authorId, me, isPrivate, reloadKey]);

  useEffect(() => {
    const reload = () => setReloadKey(key => key + 1);
    window.addEventListener(POSTS_CHANGED_EVENT, reload);
    return () => window.removeEventListener(POSTS_CHANGED_EVENT, reload);
  }, []);

  async function more() {
    const list = await loadPosts({ author: authorId, before: posts.at(-1)?.created_at, limit: PAGE }).catch(() => []);
    setPosts(current => [...current, ...list.filter(post => !current.some(shown => shown.id === post.id))]);
    setHasMore(list.length === PAGE);
  }

  // Posts may not be set up in the database yet; the rest of the profile still works.
  if (status === "failed") return null;

  return (
    <section className="panel profile-posts" id="posts">
      <div className="profile-friends-heading">
        <h2>Posts</h2>
        {own && <button type="button" className="button button-soft button-sm profile-posts-new" onClick={() => setComposing(true)}><Icon name="plus" size={16} /> New post</button>}
      </div>
      {status === "loading" && <p className="profile-friends-empty" role="status">Loading posts...</p>}
      {status === "private" && (
        <div className="private-posts">
          <span className="empty-icon" aria-hidden="true"><Icon name="lock" size={22} /></span>
          <h3>This account is private</h3>
          <p>Become friends with {name} to see their posts.</p>
        </div>
      )}
      {status === "ready" && posts.length === 0 && (
        <p className="profile-friends-empty">{own ? "Share a song, a photo from practice, or a video of your last gig." : `${name} hasn't posted yet.`}</p>
      )}
      {posts.length > 0 && (
        <ul className="post-grid">
          {posts.map(post => <li key={post.id}><PostTile post={post} /></li>)}
        </ul>
      )}
      {hasMore && <div className="friends-more"><button type="button" className="button button-outline button-sm" onClick={more}>Show more</button></div>}
      {composing && <PostComposer me={me} onCancel={() => setComposing(false)} onPosted={() => setComposing(false)} />}
    </section>
  );
}

function PostTile({ post }: { post: Post }) {
  const image = post.kind === "photo" ? post.image_urls[0] : post.kind === "song" ? post.cover_url : null;
  const label = post.kind === "song" ? `Song: ${post.audio_title}` : post.kind === "video" ? "Video" : post.image_urls.length > 1 ? `${post.image_urls.length} photos` : "Photo";
  return (
    <Link href={`/posts/${post.id}`} className={`post-tile ${toneFor(post.id)}`} aria-label={`${label}${post.caption ? `. ${post.caption.slice(0, 80)}` : ""}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- already resized and checked on upload */}
      {isProfileImageUrl(image) ? <img src={image} alt="" loading="lazy" /> : <span className="post-tile-icon"><Icon name={post.kind === "song" ? "music" : "video"} size={30} /></span>}
      {post.kind === "song" && <span className="post-tile-title">{post.audio_title}</span>}
      <span className="post-tile-kind" aria-hidden="true">
        {post.kind === "photo" && post.image_urls.length > 1 && <Icon name="grid" size={15} />}
        {post.kind === "song" && <Icon name="music" size={15} />}
        {post.kind === "video" && <Icon name="play" size={15} />}
      </span>
      <span className="post-tile-stats" aria-hidden="true"><Icon name="heart" size={15} /> {post.like_count} <Icon name="message" size={15} /> {post.comment_count}</span>
    </Link>
  );
}
