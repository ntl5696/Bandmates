import type { PostgrestError } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { deletePostImage } from "./profile-images";

export type PostKind = "photo" | "song" | "video";

export type Post = {
  id: string;
  author_id: string;
  kind: PostKind;
  caption: string;
  tags: string[];
  image_urls: string[];
  audio_url: string | null;
  audio_title: string | null;
  cover_url: string | null;
  video_url: string | null;
  created_at: string;
  /** When the caption, tags or song title were last changed. */
  edited_at: string | null;
  like_count: number;
  comment_count: number;
  liked: boolean;
};

export type Comment = { id: string; post_id: string; author_id: string; body: string; created_at: string };

export const CAPTION_LIMIT = 2200;
export const COMMENT_LIMIT = 1000;
export const MAX_PHOTOS = 10;
export const MAX_TAGS = 10;
export const FEED_PAGE = 12;
export const AUDIO_MAX_BYTES = 20 * 1024 * 1024;
const AUDIO_MAX_MINUTES = 15;
const AUDIO_BUCKET = "post-audio";

/** Fired after you post or delete, so feeds and profile grids can update. */
export const POSTS_CHANGED_EVENT = "bandmates:posts-changed";

export function postsErrorMessage(error: PostgrestError | Error) {
  const code = "code" in error ? error.code : "";
  const notSetUp = ["42P01", "42883", "PGRST202", "PGRST205"].includes(code)
    || (/posts|feed_posts|post_likes|post_comments|post_reports/.test(error.message) && /exist|find/.test(error.message));
  if (notSetUp) return "Posts aren't set up in the database yet. Run supabase/posts.sql in the Supabase SQL Editor.";
  if (/bucket not found/i.test(error.message)) return "Song uploads aren't set up yet. Run supabase/posts.sql in the Supabase SQL Editor.";
  if (/posts_tags_check/.test(error.message)) return "Add at least one instrument or genre so people know what your post is about.";
  return error.message;
}

type FeedOptions = { scope?: "friends" | "everyone"; author?: string; post?: string; before?: string; limit?: number };

export async function loadPosts({ scope = "everyone", author, post, before, limit = FEED_PAGE }: FeedOptions = {}) {
  const { data, error } = await supabase.rpc("feed_posts", {
    scope, author: author ?? null, post: post ?? null, before: before ?? null, result_limit: limit,
  });
  if (error) throw new Error(postsErrorMessage(error));
  return data as Post[];
}

export type NewPost = {
  kind: PostKind;
  caption: string;
  tags: string[];
  image_urls?: string[];
  audio_url?: string;
  audio_title?: string;
  cover_url?: string | null;
  video_url?: string;
};

export async function createPost(post: NewPost) {
  const { data, error } = await supabase.from("posts").insert({ ...post, caption: post.caption.trim() }).select("id").single();
  if (error) throw new Error(postsErrorMessage(error));
  window.dispatchEvent(new Event(POSTS_CHANGED_EVENT));
  return data.id as string;
}

export type PostEdit = { caption: string; tags: string[]; audio_title?: string };

/** Changes the words of your post. Photos, songs and videos can't be swapped after posting. */
export async function updatePost(postId: string, edit: PostEdit) {
  const { data, error } = await supabase.from("posts")
    .update({ caption: edit.caption.trim(), tags: edit.tags, ...(edit.audio_title !== undefined ? { audio_title: edit.audio_title.trim() } : {}) })
    .eq("id", postId)
    .select("caption, tags, audio_title, edited_at")
    .single();
  if (error) throw new Error(postsErrorMessage(error));
  return data as Pick<Post, "caption" | "tags" | "audio_title" | "edited_at">;
}

/** How many posts someone has made. */
export async function countPosts(authorId: string) {
  // Counts private accounts' posts too (account.sql); falls back to counting the posts you can see.
  const counted = await supabase.rpc("post_count", { author: authorId });
  if (!counted.error && typeof counted.data === "number") return counted.data;
  const { count, error } = await supabase.from("posts").select("id", { count: "exact", head: true }).eq("author_id", authorId);
  if (error) throw new Error(postsErrorMessage(error));
  return count ?? 0;
}

/** Deletes a post (yours, or anyone's if you're an admin) and its files. */
export async function deletePost(post: Pick<Post, "id" | "image_urls" | "cover_url" | "audio_url">) {
  const { error } = await supabase.from("posts").delete().eq("id", post.id);
  if (error) throw new Error(postsErrorMessage(error));
  await deletePostFiles(post);
  window.dispatchEvent(new Event(POSTS_CHANGED_EVENT));
}

/** Removes a post's pictures and song. Used after deleting, or when posting fails. */
export async function deletePostFiles(files: { image_urls?: string[]; cover_url?: string | null; audio_url?: string | null }) {
  await Promise.all([...(files.image_urls ?? []), files.cover_url].map(url => deletePostImage(url)));
  const audioPath = files.audio_url ? audioPathOf(files.audio_url) : null;
  if (audioPath) {
    const { error } = await supabase.storage.from(AUDIO_BUCKET).remove([audioPath]);
    if (error) console.error("Could not delete song file:", error.message);
  }
}

export async function setLiked(postId: string, me: string, liked: boolean) {
  const { error } = liked
    ? await supabase.from("post_likes").insert({ post_id: postId, user_id: me })
    : await supabase.from("post_likes").delete().eq("post_id", postId).eq("user_id", me);
  // Liking twice (say, from two tabs) is fine.
  if (error && error.code !== "23505") throw new Error(postsErrorMessage(error));
}

export async function loadComments(postId: string) {
  const { data, error } = await supabase.from("post_comments").select("*").eq("post_id", postId).order("created_at").limit(200);
  if (error) throw new Error(postsErrorMessage(error));
  return data as Comment[];
}

export async function addComment(postId: string, me: string, body: string) {
  const { data, error } = await supabase.from("post_comments").insert({ post_id: postId, author_id: me, body: body.trim() }).select().single();
  if (error) throw new Error(postsErrorMessage(error));
  return data as Comment;
}

export async function deleteComment(commentId: string) {
  const { error } = await supabase.from("post_comments").delete().eq("id", commentId);
  if (error) throw new Error(postsErrorMessage(error));
}

export const reportReasons = [
  { value: "not_music", label: "Not about music" },
  { value: "inappropriate", label: "Inappropriate or offensive" },
  { value: "spam", label: "Spam or a scam" },
  { value: "other", label: "Something else" },
] as const;

export async function reportPost(postId: string, reason: string, details: string) {
  const { error } = await supabase.from("post_reports").insert({ post_id: postId, reason, details: details.trim() });
  // One open report per person per post: a repeat counts as sent.
  if (error && error.code !== "23505") throw new Error(postsErrorMessage(error));
}

/* ---------- Songs ---------- */

const AUDIO_TYPES: Record<string, string> = {
  "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/aac": "aac",
  "audio/wav": "wav", "audio/x-wav": "wav", "audio/wave": "wav", "audio/ogg": "ogg", "audio/flac": "flac", "audio/x-flac": "flac",
};
const AUDIO_EXTENSIONS: Record<string, string> = { mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", wav: "audio/wav", ogg: "audio/ogg", flac: "audio/flac" };

/** The file's audio type, from what the browser says or, failing that, its extension. */
function audioTypeOf(file: File) {
  if (AUDIO_TYPES[file.type]) return { type: file.type, extension: AUDIO_TYPES[file.type] };
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  return AUDIO_EXTENSIONS[extension] ? { type: AUDIO_EXTENSIONS[extension], extension } : null;
}

/**
 * Makes sure a file is a song the browser can actually play, and returns its length in seconds.
 * Throws a friendly message otherwise.
 */
export async function checkAudioFile(file: File) {
  if (!audioTypeOf(file)) throw new Error("Please choose an MP3, M4A, WAV, OGG, or FLAC file.");
  if (file.size > AUDIO_MAX_BYTES) throw new Error("That file is over 20 MB. Try exporting it as an MP3.");
  const url = URL.createObjectURL(file);
  try {
    const duration = await new Promise<number>((resolve, reject) => {
      const audio = new Audio();
      audio.preload = "metadata";
      audio.onloadedmetadata = () => resolve(audio.duration);
      audio.onerror = () => reject(new Error("We couldn't play that file. It may be damaged, or not really audio."));
      audio.src = url;
    });
    if (!Number.isFinite(duration) || duration < 1) throw new Error("That file doesn't seem to have any sound in it.");
    if (duration > AUDIO_MAX_MINUTES * 60) throw new Error(`Songs can be up to ${AUDIO_MAX_MINUTES} minutes long.`);
    return duration;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function uploadSong(userId: string, file: File) {
  const audio = audioTypeOf(file);
  if (!audio) throw new Error("Please choose an MP3, M4A, WAV, OGG, or FLAC file.");
  const path = `${userId}/${crypto.randomUUID()}.${audio.extension}`;
  const { error } = await supabase.storage.from(AUDIO_BUCKET).upload(path, file, { contentType: audio.type, cacheControl: "31536000" });
  if (error) throw new Error(postsErrorMessage(error));
  return supabase.storage.from(AUDIO_BUCKET).getPublicUrl(path).data.publicUrl;
}

const audioPrefix = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${AUDIO_BUCKET}/`;

function audioPathOf(url: string) {
  return url.startsWith(audioPrefix) ? decodeURIComponent(url.slice(audioPrefix.length)) : null;
}

/** Only play songs stored in our own bucket. */
export const isOurAudio = (url: string | null | undefined): url is string => typeof url === "string" && url.startsWith(audioPrefix);

/* ---------- Videos ---------- */

export type VideoLink = { site: "youtube" | "vimeo"; id: string; url: string; embed: string; thumbnail: string | null };

/**
 * Understands the usual ways of sharing a YouTube or Vimeo video
 * (watch links, youtu.be, Shorts, embeds), and returns one standard form.
 */
export function parseVideoLink(input: string): VideoLink | null {
  let url: URL;
  try {
    url = new URL(input.trim().replace(/^(?!https?:\/\/)/, "https://"));
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www\.|m\.|music\.)/, "");
  let youtube: string | null = null;
  if (host === "youtu.be") youtube = url.pathname.slice(1).split("/")[0];
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    youtube = url.searchParams.get("v") ?? url.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1] ?? null;
  }
  if (youtube && /^[A-Za-z0-9_-]{11}$/.test(youtube)) {
    return {
      site: "youtube", id: youtube,
      url: `https://www.youtube.com/watch?v=${youtube}`,
      // The privacy-enhanced player doesn't set YouTube cookies until someone presses play.
      embed: `https://www.youtube-nocookie.com/embed/${youtube}`,
      thumbnail: `https://i.ytimg.com/vi/${youtube}/hqdefault.jpg`,
    };
  }
  const vimeo = host === "vimeo.com" ? url.pathname.match(/^\/(?:video\/)?(\d{1,12})/)?.[1]
    : host === "player.vimeo.com" ? url.pathname.match(/^\/video\/(\d{1,12})/)?.[1] : undefined;
  if (vimeo) return { site: "vimeo", id: vimeo, url: `https://vimeo.com/${vimeo}`, embed: `https://player.vimeo.com/video/${vimeo}?dnt=1`, thumbnail: null };
  return null;
}

/** "2h", "3d", "Mar 4": how long ago something was posted. */
export function postedAgo(iso: string) {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 1440) return `${Math.round(minutes / 60)}h`;
  if (minutes < 10080) return `${Math.round(minutes / 1440)}d`;
  const date = new Date(iso);
  return date.toLocaleDateString([], { month: "short", day: "numeric", ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
}
