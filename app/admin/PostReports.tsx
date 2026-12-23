"use client";

import { handleOf, profileHref } from "../../lib/profiles";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import Avatar from "../Avatar";
import Icon from "../Icon";
import { getProfiles, type MiniProfile } from "../../lib/profile-cache";
import { isProfileImageUrl } from "../../lib/profile-image-url";
import { deletePost, isOurAudio, parseVideoLink, postsErrorMessage, reportReasons, type Post } from "../../lib/posts";
import { supabase } from "../../lib/supabase";

type PostReport = { id: string; post_id: string; reason: string; details: string; created_at: string };
const reasonLabel = (value: string) => reportReasons.find(reason => reason.value === value)?.label ?? value;

/** Open reports with their posts and authors, or an error message. */
async function fetchReports() {
  const { data, error } = await supabase.from("post_reports").select("id, post_id, reason, details, created_at").eq("status", "open").order("created_at");
  if (error) return postsErrorMessage(error);
  const ids = [...new Set(data.map(report => report.post_id))];
  const { data: rows, error: postError } = ids.length ? await supabase.from("posts").select("*").in("id", ids) : { data: [], error: null };
  if (postError) return postError.message;
  const list = rows as Post[];
  return {
    reports: data as PostReport[],
    posts: new Map(list.map(post => [post.id, post])),
    authors: await getProfiles(list.map(post => post.author_id)),
  };
}

/** Posts members have reported, for the admin page. */
export default function PostReports() {
  const [reports, setReports] = useState<PostReport[]>([]);
  const [posts, setPosts] = useState<Map<string, Post>>(new Map());
  const [authors, setAuthors] = useState<Map<string, MiniProfile>>(new Map());
  const [status, setStatus] = useState("loading");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");

  const apply = useCallback((result: Awaited<ReturnType<typeof fetchReports>>) => {
    if (typeof result === "string") return setStatus(result);
    setAuthors(result.authors);
    setReports(result.reports);
    setPosts(result.posts);
    setStatus("ready");
  }, []);
  const load = useCallback(async () => apply(await fetchReports()), [apply]);

  useEffect(() => {
    let stale = false;
    fetchReports().then(result => { if (!stale) apply(result); });
    return () => { stale = true; };
  }, [apply]);

  async function remove(post: Post) {
    if (!window.confirm("Delete this post for everyone?")) return;
    setBusy(post.id);
    try {
      // Its reports are deleted with it.
      await deletePost(post);
      setNote("Post deleted.");
      await load();
    } catch (error) {
      setNote(`Couldn't delete it: ${error instanceof Error ? error.message : "unknown error"}`);
    } finally {
      setBusy("");
    }
  }

  async function dismiss(postId: string) {
    setBusy(postId);
    const { error } = await supabase.from("post_reports").update({ status: "dismissed", reviewed_at: new Date().toISOString() }).eq("post_id", postId).eq("status", "open");
    setBusy("");
    setNote(error ? `Couldn't update the reports: ${error.message}` : "Reports dismissed.");
    if (!error) await load();
  }

  const byPost = new Map<string, PostReport[]>();
  for (const report of reports) byPost.set(report.post_id, [...(byPost.get(report.post_id) ?? []), report]);

  return (
    <section className="admin-post-reports" aria-labelledby="post-reports-heading">
      <div className="results-heading"><h2 id="post-reports-heading">Reported posts</h2>{status === "ready" && <span>{byPost.size} open</span>}</div>
      <p className="form-note" role="status" aria-live="polite">{note}</p>
      {status === "loading" && <p className="page-loading" role="status">Loading reported posts...</p>}
      {status !== "loading" && status !== "ready" && <p className="error-state" role="alert">Couldn&apos;t load reported posts: {status}</p>}
      {status === "ready" && byPost.size === 0 && <div className="empty-state"><span className="empty-icon" aria-hidden="true"><Icon name="check" size={22} /></span><h3>All clear</h3><p>No reported posts right now.</p></div>}
      <div className="admin-list">
        {[...byPost.entries()].map(([postId, postReports]) => {
          const post = posts.get(postId);
          if (!post) return null;
          const author = authors.get(post.author_id);
          const video = post.video_url ? parseVideoLink(post.video_url) : null;
          return (
            <article key={postId} className="admin-card admin-post">
              <div className="admin-body">
                <div className="admin-who">
                  <Avatar name={handleOf(author, "?")} seed={post.author_id} src={author?.avatar_url} size="lg" />
                  <div>
                    <h2><Link href={`/posts/${post.id}`}>{post.kind === "song" ? post.audio_title : post.kind === "video" ? "Video post" : "Photo post"}</Link></h2>
                    <p className="musician-location">by <Link href={profileHref({ id: post.author_id, username: author?.username })}>{handleOf(author)}</Link></p>
                  </div>
                  <span className="admin-count">{postReports.length} {postReports.length === 1 ? "report" : "reports"}</span>
                </div>
                <div className="admin-post-media">
                  {/* eslint-disable-next-line @next/next/no-img-element -- already resized and checked on upload */}
                  {post.image_urls.filter(isProfileImageUrl).map(url => <img key={url} src={url} alt="" />)}
                  {/* eslint-disable-next-line @next/next/no-img-element -- already resized and checked on upload */}
                  {isProfileImageUrl(post.cover_url) && <img src={post.cover_url} alt="Song cover" />}
                  {isOurAudio(post.audio_url) && <audio controls preload="none" src={post.audio_url} />}
                  {video && <a href={video.url} target="_blank" rel="noopener noreferrer">{video.url} (opens in a new tab)</a>}
                </div>
                {post.caption && <p className="admin-text">&ldquo;{post.caption}&rdquo;</p>}
                <p className="hashtags">{post.tags.map(tag => <span key={tag}>#{tag.replace(/\s+/g, "")}</span>)}</p>
                <ul className="admin-reports">
                  {postReports.map(report => (
                    <li key={report.id}>
                      <strong>{reasonLabel(report.reason)}</strong>
                      <time dateTime={report.created_at}>{new Date(report.created_at).toLocaleDateString()}</time>
                      {report.details && <p>{report.details}</p>}
                    </li>
                  ))}
                </ul>
                <div className="admin-actions">
                  <button type="button" className="button button-primary button-sm" disabled={busy === postId} onClick={() => remove(post)}><Icon name="trash" size={16} /> Delete post</button>
                  <button type="button" className="button button-ghost button-sm" disabled={busy === postId} onClick={() => dismiss(postId)}>Dismiss</button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
