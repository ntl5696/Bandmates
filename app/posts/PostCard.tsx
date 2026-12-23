"use client";

import { handleOf, profileHref } from "../../lib/profiles";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import Avatar from "../Avatar";
import Icon from "../Icon";
import EditPost from "./EditPost";
import PostMedia from "./PostMedia";
import ReportPost from "./ReportPost";
import { blockedLanguageMessage, containsBlockedLanguage } from "../../lib/moderation";
import { getProfiles, type MiniProfile } from "../../lib/profile-cache";
import {
  addComment, COMMENT_LIMIT, deleteComment, deletePost, loadComments, postedAgo, setLiked, type Comment, type Post,
} from "../../lib/posts";

const CAPTION_PREVIEW = 180;

type PostCardProps = {
  post: Post;
  author: MiniProfile | undefined;
  me: string;
  /** Show every comment straight away, as on a post's own page. */
  expanded?: boolean;
  onDeleted: (id: string) => void;
};

export default function PostCard({ post: original, author, me, expanded = false, onDeleted }: PostCardProps) {
  // The post as shown, including any edits made here.
  const [post, setPost] = useState(original);
  const [editing, setEditing] = useState(false);
  const [liked, setLikedState] = useState(post.liked);
  const [likes, setLikes] = useState(post.like_count);
  const [burst, setBurst] = useState(false);
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [commentCount, setCommentCount] = useState(post.comment_count);
  const [commenters, setCommenters] = useState<Map<string, MiniProfile>>(new Map());
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [showCaption, setShowCaption] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const commentInput = useRef<HTMLInputElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const own = post.author_id === me;
  const name = handleOf(author);
  const authorHref = profileHref({ id: post.author_id, username: author?.username });

  async function openComments() {
    try {
      const loaded = await loadComments(post.id);
      setCommenters(await getProfiles(loaded.map(comment => comment.author_id)));
      setComments(loaded);
      setCommentCount(loaded.length);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Couldn't load comments.");
    }
  }

  // On a post's own page, comments load straight away.
  useEffect(() => {
    if (!expanded) return;
    let stale = false;
    loadComments(post.id)
      .then(async loaded => {
        const people = await getProfiles(loaded.map(comment => comment.author_id));
        if (stale) return;
        setCommenters(people);
        setComments(loaded);
        setCommentCount(loaded.length);
      })
      .catch(problem => { if (!stale) setError(problem instanceof Error ? problem.message : "Couldn't load comments."); });
    return () => { stale = true; };
  }, [expanded, post.id]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointer = (event: PointerEvent) => { if (!menu.current?.contains(event.target as Node)) setMenuOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setMenuOpen(false); };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onPointer); document.removeEventListener("keydown", onKey); };
  }, [menuOpen]);

  async function toggleLike(want = !liked) {
    if (want === liked) return;
    // Show it right away, and undo if saving fails.
    setLikedState(want);
    setLikes(count => count + (want ? 1 : -1));
    try {
      await setLiked(post.id, me, want);
    } catch (problem) {
      setLikedState(!want);
      setLikes(count => count + (want ? -1 : 1));
      setError(problem instanceof Error ? problem.message : "Couldn't save that.");
    }
  }

  // Double-tap a photo to like it, like on Instagram.
  function doubleTap() {
    setBurst(true);
    setTimeout(() => setBurst(false), 700);
    void toggleLike(true);
  }

  const commentFlagged = containsBlockedLanguage(draft);

  async function submitComment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.trim() || commentFlagged) return;
    setSending(true);
    setError("");
    try {
      const comment = await addComment(post.id, me, draft);
      const people = await getProfiles([me]);
      setCommenters(current => new Map([...current, ...people]));
      setComments(current => [...(current ?? []), comment]);
      setCommentCount(count => count + 1);
      setDraft("");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Couldn't post your comment.");
    } finally {
      setSending(false);
    }
  }

  async function removeComment(comment: Comment) {
    if (!window.confirm("Delete this comment?")) return;
    try {
      await deleteComment(comment.id);
      setComments(current => current?.filter(item => item.id !== comment.id) ?? null);
      setCommentCount(count => count - 1);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Couldn't delete that comment.");
    }
  }

  async function copyLink() {
    setMenuOpen(false);
    const url = `${window.location.origin}/posts/${post.id}`;
    try {
      if (navigator.share) await navigator.share({ title: `${name} on Bandmates`, url });
      else { await navigator.clipboard.writeText(url); setNote("Link copied"); }
    } catch (problem) {
      if (problem instanceof Error && problem.name === "AbortError") return;
      setNote("Couldn't copy the link");
    }
    setTimeout(() => setNote(""), 2500);
  }

  async function remove() {
    setMenuOpen(false);
    if (!window.confirm("Delete this post? This can't be undone.")) return;
    try {
      await deletePost(post);
      onDeleted(post.id);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Couldn't delete this post.");
    }
  }

  const longCaption = post.caption.length > CAPTION_PREVIEW && !showCaption && !expanded;

  return (
    <article className="post-card" aria-label={`Post by ${name}`}>
      <header className="post-head">
        <Link href={authorHref} className="post-author">
          <Avatar name={name} seed={post.author_id} src={author?.avatar_url} size="sm" />
          <span><strong>{name}</strong>{author?.area && <small>{author.area.split(",")[0]}</small>}</span>
        </Link>
        <Link href={`/posts/${post.id}`} className="post-time"><time dateTime={post.created_at} title={new Date(post.created_at).toLocaleString()}>{postedAgo(post.created_at)}</time></Link>
        {post.edited_at && <span className="post-edited" title={`Edited ${new Date(post.edited_at).toLocaleString()}`}>Edited</span>}
        <div className="post-menu-wrap" ref={menu}>
          <button type="button" className="icon-button" onClick={() => setMenuOpen(open => !open)} aria-expanded={menuOpen} aria-label="Post options" title="More"><Icon name="more" /></button>
          {menuOpen && (
            <div className="friend-menu post-menu">
              <button type="button" onClick={copyLink}><Icon name="link" size={16} /> Share link</button>
              {own && <button type="button" onClick={() => { setMenuOpen(false); setEditing(true); }}><Icon name="edit" size={16} /> Edit post</button>}
              {own
                ? <button type="button" className="is-danger" onClick={remove}><Icon name="trash" size={16} /> Delete post</button>
                : <button type="button" className="is-danger" onClick={() => { setMenuOpen(false); setReporting(true); }}><Icon name="flag" size={16} /> Report post</button>}
            </div>
          )}
        </div>
      </header>

      <div className="post-media">
        <PostMedia post={post} authorName={name} onDoubleTap={doubleTap} />
        {burst && <span className="post-burst" aria-hidden="true"><Icon name="heart" size={84} /></span>}
      </div>

      <div className="post-body">
        <div className="post-actions">
          <button type="button" className={`icon-button post-like${liked ? " is-liked" : ""}`} onClick={() => toggleLike()} aria-pressed={liked} aria-label={liked ? "Unlike" : "Like"} title={liked ? "Unlike" : "Like"}><Icon name="heart" size={22} /></button>
          <button type="button" className="icon-button" onClick={() => { if (!comments) void openComments(); setTimeout(() => commentInput.current?.focus(), 0); }} aria-label="Comment" title="Comment"><Icon name="message" size={21} /></button>
          <button type="button" className="icon-button" onClick={copyLink} aria-label="Share" title="Share"><Icon name="share" size={20} /></button>
          <span className="post-note" role="status" aria-live="polite">{note}</span>
        </div>
        {likes > 0 && <p className="post-likes">{likes.toLocaleString()} {likes === 1 ? "like" : "likes"}</p>}

        {post.caption && (
          <p className="post-caption">
            <Link href={authorHref}><strong>{name}</strong></Link>{" "}
            {longCaption ? <>{post.caption.slice(0, CAPTION_PREVIEW).trimEnd()}... <button type="button" className="post-more" onClick={() => setShowCaption(true)}>more</button></> : post.caption}
          </p>
        )}
        <p className="hashtags post-tags">{post.tags.map(tag => <span key={tag}>#{tag.replace(/\s+/g, "")}</span>)}</p>

        {!comments && commentCount > 0 && !expanded && (
          <button type="button" className="post-more post-view-comments" onClick={openComments}>
            View {commentCount === 1 ? "1 comment" : `all ${commentCount} comments`}
          </button>
        )}
        {comments && comments.length > 0 && (
          <ul className="post-comments">
            {comments.map(comment => {
              const person = commenters.get(comment.author_id);
              return (
                <li key={comment.id}>
                  <Link href={profileHref({ id: comment.author_id, username: person?.username })} className="post-comment-avatar" aria-hidden="true" tabIndex={-1}><Avatar name={handleOf(person, "?")} seed={comment.author_id} src={person?.avatar_url} size="sm" /></Link>
                  <p>
                    <Link href={profileHref({ id: comment.author_id, username: person?.username })}><strong>{handleOf(person)}</strong></Link>{" "}
                    {comment.body}
                    <small><time dateTime={comment.created_at}>{postedAgo(comment.created_at)}</time></small>
                  </p>
                  {(comment.author_id === me || own) && (
                    <button type="button" className="icon-button post-comment-delete" onClick={() => removeComment(comment)} aria-label="Delete comment" title="Delete comment"><Icon name="trash" size={14} /></button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <form className="post-comment-form" onSubmit={submitComment}>
          <label className="visually-hidden" htmlFor={`comment-${post.id}`}>Add a comment</label>
          <input id={`comment-${post.id}`} ref={commentInput} maxLength={COMMENT_LIMIT} value={draft} onChange={event => setDraft(event.target.value)} placeholder="Add a comment..." aria-invalid={commentFlagged || undefined} autoComplete="off" />
          <button className="post-comment-send" disabled={!draft.trim() || sending || commentFlagged}>{sending ? "Posting..." : "Post"}</button>
        </form>
        {commentFlagged && <p className="field-error" role="alert">{blockedLanguageMessage}</p>}
        {error && <p className="field-error" role="alert">{error}</p>}
      </div>

      {editing && (
        <EditPost
          post={post}
          me={me}
          onCancel={() => setEditing(false)}
          onSaved={changes => { setPost(current => ({ ...current, ...changes })); setEditing(false); setNote("Post updated"); setTimeout(() => setNote(""), 2500); }}
        />
      )}
      {reporting && <ReportPost postId={post.id} authorName={name} onClose={() => setReporting(false)} />}
    </article>
  );
}
