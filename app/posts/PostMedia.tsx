"use client";

import { useRef, useState } from "react";
import { toneFor } from "../Avatar";
import Icon from "../Icon";
import { isProfileImageUrl } from "../../lib/profile-image-url";
import { isOurAudio, parseVideoLink, type Post } from "../../lib/posts";

// Like Instagram: the first photo sets the shape, from a little taller than square to wide.
const clampRatio = (ratio: number) => Math.min(1.91, Math.max(0.8, ratio));

function Photos({ post, onDoubleTap }: { post: Post; onDoubleTap: () => void }) {
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [ratio, setRatio] = useState(1);
  const images = post.image_urls.filter(isProfileImageUrl);
  const go = (next: number) => track.current?.scrollTo({ left: next * track.current.clientWidth, behavior: "smooth" });

  return (
    <div className="post-photos" style={{ aspectRatio: String(ratio) }}>
      <div
        className="post-photo-track"
        ref={track}
        onScroll={event => setIndex(Math.round(event.currentTarget.scrollLeft / event.currentTarget.clientWidth))}
        onDoubleClick={onDoubleTap}
        tabIndex={images.length > 1 ? 0 : undefined}
        aria-label={images.length > 1 ? `${images.length} photos. Use the arrow buttons to see more.` : undefined}
      >
        {images.map((url, position) => (
          // eslint-disable-next-line @next/next/no-img-element -- already resized and checked on upload; served straight from storage
          <img
            key={url}
            src={url}
            alt={images.length > 1 ? `Photo ${position + 1} of ${images.length}` : "Photo"}
            loading={position === 0 ? "eager" : "lazy"}
            draggable={false}
            onLoad={position === 0 ? event => setRatio(clampRatio(event.currentTarget.naturalWidth / event.currentTarget.naturalHeight)) : undefined}
          />
        ))}
      </div>
      {images.length > 1 && (
        <>
          {index > 0 && <button type="button" className="post-photo-nav is-prev" onClick={() => go(index - 1)} aria-label="Previous photo"><Icon name="arrow-left" size={16} /></button>}
          {index < images.length - 1 && <button type="button" className="post-photo-nav is-next" onClick={() => go(index + 1)} aria-label="Next photo"><Icon name="arrow-right" size={16} /></button>}
          <span className="post-photo-count" aria-hidden="true">{index + 1}/{images.length}</span>
          <span className="post-photo-dots" aria-hidden="true">{images.map((url, position) => <i key={url} className={position === index ? "is-current" : undefined} />)}</span>
        </>
      )}
    </div>
  );
}

function Song({ post, authorName }: { post: Post; authorName: string }) {
  return (
    <div className={`post-song ${toneFor(post.id)}`}>
      <div className="post-song-cover">
        {/* eslint-disable-next-line @next/next/no-img-element -- already resized and checked on upload */}
        {isProfileImageUrl(post.cover_url) ? <img src={post.cover_url} alt={`Cover for ${post.audio_title}`} /> : <Icon name="music" size={40} />}
      </div>
      <div className="post-song-info">
        <span className="post-song-label"><Icon name="music" size={14} /> Song</span>
        <strong>{post.audio_title}</strong>
        <span>{authorName}</span>
        {isOurAudio(post.audio_url) && <audio controls preload="none" src={post.audio_url} aria-label={`Play ${post.audio_title}`} />}
      </div>
    </div>
  );
}

/** Videos load from YouTube or Vimeo only when someone presses play. */
function Video({ post }: { post: Post }) {
  const [playing, setPlaying] = useState(false);
  const video = post.video_url ? parseVideoLink(post.video_url) : null;
  if (!video) return null;
  const site = video.site === "youtube" ? "YouTube" : "Vimeo";
  return (
    <div className={`post-video ${toneFor(post.id)}`}>
      {playing ? (
        <iframe
          src={`${video.embed}${video.embed.includes("?") ? "&" : "?"}autoplay=1`}
          title={`Video from ${site}`}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      ) : (
        <button type="button" className="post-video-start" onClick={() => setPlaying(true)}>
          <span className="post-video-play"><Icon name="play" size={26} /></span>
          <span>Play video from {site}</span>
        </button>
      )}
    </div>
  );
}

export default function PostMedia({ post, authorName, onDoubleTap }: { post: Post; authorName: string; onDoubleTap: () => void }) {
  if (post.kind === "photo") return <Photos post={post} onDoubleTap={onDoubleTap} />;
  if (post.kind === "song") return <Song post={post} authorName={authorName} />;
  return <Video post={post} />;
}
