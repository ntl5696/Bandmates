"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import Avatar from "../Avatar";
import Icon from "../Icon";
import PostCard from "../posts/PostCard";
import PostComposer from "../posts/PostComposer";
import { getProfiles, type MiniProfile } from "../../lib/profile-cache";
import { handleOf } from "../../lib/profiles";
import { FEED_PAGE, loadPosts, POSTS_CHANGED_EVENT, type Post, type PostKind } from "../../lib/posts";
import { useUser } from "../../lib/useUser";

type Scope = "friends" | "everyone" | "mine";

const TABS: { scope: Scope; label: string; description: string }[] = [
  { scope: "friends", label: "Friends", description: "Posts from you and your friends" },
  { scope: "everyone", label: "Everyone", description: "Posts from everyone" },
  { scope: "mine", label: "Yours", description: "Only your posts" },
];
type Status = "loading" | "ready" | { error: string };

/** "Yours" is your own posts; the other tabs are feed scopes. */
const queryFor = (scope: Scope, me: string) => (scope === "mine" ? { author: me } : { scope });

export default function FeedPage() {
  const user = useUser();
  const [scope, setScope] = useState<Scope>("friends");
  const [posts, setPosts] = useState<Post[]>([]);
  const [authors, setAuthors] = useState<Map<string, MiniProfile>>(new Map());
  const [status, setStatus] = useState<Status>("loading");
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [composing, setComposing] = useState<PostKind | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const sentinel = useRef<HTMLDivElement>(null);

  const addAuthors = useCallback(async (ids: string[]) => {
    const found = await getProfiles(ids);
    setAuthors(current => new Map([...current, ...found]));
  }, []);

  // The first page, again whenever the tab changes or someone posts.
  useEffect(() => {
    if (!user) return;
    let stale = false;
    loadPosts(queryFor(scope, user.id))
      .then(async list => {
        // Your own name and picture are for the "share something" box.
        await addAuthors([user.id, ...list.map(post => post.author_id)]);
        if (stale) return;
        setPosts(list);
        setHasMore(list.length === FEED_PAGE);
        setStatus("ready");
      })
      .catch(error => { if (!stale) setStatus({ error: error instanceof Error ? error.message : "Couldn't load the feed." }); });
    return () => { stale = true; };
  }, [user, scope, reloadKey, addAuthors]);

  useEffect(() => {
    const reload = () => setReloadKey(key => key + 1);
    window.addEventListener(POSTS_CHANGED_EVENT, reload);
    return () => window.removeEventListener(POSTS_CHANGED_EVENT, reload);
  }, []);

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore || !posts.length || !user) return;
    setLoadingMore(true);
    try {
      const list = await loadPosts({ ...queryFor(scope, user.id), before: posts.at(-1)!.created_at });
      await addAuthors(list.map(post => post.author_id));
      setPosts(current => [...current, ...list.filter(post => !current.some(shown => shown.id === post.id))]);
      setHasMore(list.length === FEED_PAGE);
    } catch {
      setHasMore(false);
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, hasMore, posts, scope, addAuthors, user]);

  // Keep going as you scroll, like a social feed. The button below still works without it.
  useEffect(() => {
    const target = sentinel.current;
    if (!target || !hasMore) return;
    const observer = new IntersectionObserver(entries => { if (entries[0].isIntersecting) void loadMore(); }, { rootMargin: "600px" });
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasMore, loadMore]);

  if (user === null) {
    return (
      <section className="gated-state">
        <span className="badge"><Icon name="music" size={14} /> Hear what people are making</span>
        <h1>Share your <span>sound.</span></h1>
        <p>Sign in to post songs, photos, and videos, and see what other musicians are working on.</p>
        <Link className="button button-primary" href="/login">Sign in to continue <Icon name="arrow-right" /></Link>
      </section>
    );
  }
  if (user === undefined) return <p className="page-loading" role="status">Loading the feed...</p>;

  const me = authors.get(user.id);
  const switchScope = (next: Scope) => { if (next !== scope) { setScope(next); setStatus("loading"); setPosts([]); } };

  return (
    <section className="feed-page">
      <div className="feed-column">
        <div className="share-prompt">
          <Avatar name={handleOf(me, user.email ?? "?")} seed={user.id} src={me?.avatar_url} />
          <button type="button" className="share-prompt-open" onClick={() => setComposing("photo")}>Share something you made...</button>
          <div className="share-prompt-kinds">
            <button type="button" className="button button-ghost button-sm" onClick={() => setComposing("photo")}><Icon name="image" size={16} /> Photos</button>
            <button type="button" className="button button-ghost button-sm" onClick={() => setComposing("song")}><Icon name="music" size={16} /> Song</button>
            <button type="button" className="button button-ghost button-sm" onClick={() => setComposing("video")}><Icon name="video" size={16} /> Video</button>
          </div>
        </div>

        <div className="friends-tabs feed-tabs" role="tablist" aria-label="Whose posts">
          {TABS.map(tab => (
            <button key={tab.scope} type="button" role="tab" className="friends-tab" aria-selected={scope === tab.scope} aria-controls="feed-posts" onClick={() => switchScope(tab.scope)}>
              {tab.label}
            </button>
          ))}
        </div>

        <div id="feed-posts" role="tabpanel" aria-label={TABS.find(tab => tab.scope === scope)?.description} aria-busy={status === "loading"}>
          {status === "loading" && <p className="page-loading" role="status">Loading posts...</p>}
          {typeof status === "object" && <p className="error-state" role="alert">{status.error}</p>}
          {status === "ready" && posts.length === 0 && (
            <div className="empty-state">
              <span className="empty-icon" aria-hidden="true"><Icon name="music" size={22} /></span>
              <h3>{scope === "friends" ? "Nothing from your friends yet" : scope === "mine" ? "You haven't posted yet" : "No posts yet"}</h3>
              <p>{scope === "friends" ? "Share something you made, see what everyone is posting, or add more friends." : scope === "mine" ? "Share a song, a photo from practice, or a video of your last gig." : "Be the first: share a song, a photo from practice, or a video of your last gig."}</p>
              <div className="empty-actions">
                <button type="button" className="button button-primary button-sm" onClick={() => setComposing("song")}><Icon name="plus" size={16} /> New post</button>
                {scope === "friends" && <button type="button" className="button button-outline button-sm" onClick={() => switchScope("everyone")}>See everyone</button>}
              </div>
            </div>
          )}
          <div className="post-list">
            {posts.map(post => (
              <PostCard key={post.id} post={post} author={authors.get(post.author_id)} me={user.id} onDeleted={id => setPosts(current => current.filter(item => item.id !== id))} />
            ))}
          </div>
          {hasMore && (
            <div className="friends-more" ref={sentinel}>
              <button type="button" className="button button-outline button-sm" disabled={loadingMore} onClick={loadMore}>{loadingMore ? "Loading..." : "Load more"}</button>
            </div>
          )}
        </div>
      </div>

      {composing && (
        <PostComposer
          me={user.id}
          startWith={composing}
          onCancel={() => setComposing(null)}
          onPosted={() => { setComposing(null); if (scope === "everyone") switchScope("friends"); }}
        />
      )}
    </section>
  );
}
