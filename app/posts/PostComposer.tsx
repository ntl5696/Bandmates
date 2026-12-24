"use client";

import { useEffect, useRef, useState } from "react";
import Icon, { type IconName } from "../Icon";
import PostTags from "./PostTags";
import { precheckImage } from "../../lib/image-precheck";
import { blockedLanguageMessage, containsBlockedLanguage } from "../../lib/moderation";
import { checkImageFile, loadImage, savePostImage } from "../../lib/profile-images";
import {
  CAPTION_LIMIT, checkAudioFile, createPost, deletePostFiles, MAX_PHOTOS, MAX_TAGS, parseVideoLink, uploadSong, type PostKind,
} from "../../lib/posts";
import { useModal } from "../../lib/useModal";

type Picked = { key: string; url: string; image: HTMLImageElement };

const KINDS: { kind: PostKind; label: string; icon: IconName; hint: string }[] = [
  { kind: "photo", label: "Photos", icon: "image", hint: "Gear, gigs, studio days. Up to 10 photos." },
  { kind: "song", label: "Song", icon: "music", hint: "Share something you recorded: MP3, M4A, WAV, OGG, or FLAC, up to 20 MB." },
  { kind: "video", label: "Video", icon: "video", hint: "Paste a YouTube or Vimeo link to a performance, cover, or lesson." },
];

const formatLength = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;

type PostComposerProps = { me: string; startWith?: PostKind; onCancel: () => void; onPosted: (id: string) => void };

/** Make a post: photos, a song you made, or a video link, tagged with instruments or genres. */
export default function PostComposer({ me, startWith = "photo", onCancel, onPosted }: PostComposerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState<PostKind>(startWith);
  const [photos, setPhotos] = useState<Picked[]>([]);
  const [song, setSong] = useState<{ file: File; url: string; duration: number } | null>(null);
  const [songTitle, setSongTitle] = useState("");
  const [cover, setCover] = useState<Picked | null>(null);
  const [videoInput, setVideoInput] = useState("");
  const [caption, setCaption] = useState("");
  const [instruments, setInstruments] = useState<string[]>([]);
  const [genres, setGenres] = useState<string[]>([]);
  const [checking, setChecking] = useState(false);
  const [fileError, setFileError] = useState("");
  const [posting, setPosting] = useState("");
  const [error, setError] = useState("");
  // Object URLs to release when the composer closes.
  const urls = useRef<string[]>([]);

  useModal(dialogRef);

  useEffect(() => {
    const made = urls.current;
    return () => { for (const url of made) URL.revokeObjectURL(url); };
  }, []);

  async function pickImage(file: File): Promise<Picked> {
    checkImageFile(file);
    const url = URL.createObjectURL(file);
    urls.current.push(url);
    const image = await loadImage(url);
    const problem = await precheckImage(image);
    if (problem) throw new Error(problem);
    return { key: crypto.randomUUID(), url, image };
  }

  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    setFileError("");
    const room = MAX_PHOTOS - photos.length;
    const chosen = [...files].slice(0, room);
    if (files.length > room) setFileError(`Posts can have up to ${MAX_PHOTOS} photos, so only the first ${room} were added.`);
    setChecking(true);
    for (const file of chosen) {
      try {
        const picked = await pickImage(file);
        setPhotos(current => [...current, picked]);
      } catch (problem) {
        setFileError(`${file.name}: ${problem instanceof Error ? problem.message : "couldn't be added."}`);
      }
    }
    setChecking(false);
  }

  async function chooseSong(file: File | undefined) {
    if (!file) return;
    setFileError("");
    setChecking(true);
    try {
      const duration = await checkAudioFile(file);
      const url = URL.createObjectURL(file);
      urls.current.push(url);
      setSong({ file, url, duration });
      if (!songTitle.trim()) setSongTitle(file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim().slice(0, 100));
    } catch (problem) {
      setFileError(problem instanceof Error ? problem.message : "That file couldn't be added.");
    } finally {
      setChecking(false);
    }
  }

  async function chooseCover(file: File | undefined) {
    if (!file) return;
    setFileError("");
    setChecking(true);
    try {
      setCover(await pickImage(file));
    } catch (problem) {
      setFileError(problem instanceof Error ? problem.message : "That picture couldn't be added.");
    } finally {
      setChecking(false);
    }
  }

  function movePhoto(index: number, step: number) {
    setPhotos(current => {
      const next = [...current];
      const [item] = next.splice(index, 1);
      next.splice(index + step, 0, item);
      return next;
    });
  }

  const video = kind === "video" ? parseVideoLink(videoInput) : null;
  const tags = [...instruments, ...genres];
  const flagged = {
    caption: containsBlockedLanguage(caption),
    title: kind === "song" && containsBlockedLanguage(songTitle),
  };
  const mediaReady = kind === "photo" ? photos.length > 0 : kind === "song" ? Boolean(song && songTitle.trim()) : Boolean(video);
  const tooManyTags = tags.length > MAX_TAGS;
  const canPost = mediaReady && tags.length > 0 && !tooManyTags && !flagged.caption && !flagged.title && !checking && !posting;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canPost) return;
    setError("");
    // Files uploaded so far, so a failed post doesn't leave them behind.
    const uploaded: { image_urls: string[]; cover_url: string | null; audio_url: string | null } = { image_urls: [], cover_url: null, audio_url: null };
    try {
      if (kind === "photo") {
        for (const [index, photo] of photos.entries()) {
          setPosting(photos.length > 1 ? `Checking photo ${index + 1} of ${photos.length}...` : "Checking your photo...");
          try {
            uploaded.image_urls.push(await savePostImage(me, photo.image));
          } catch (problem) {
            throw new Error(`Photo ${index + 1}: ${problem instanceof Error ? problem.message : "couldn't be added."}`);
          }
        }
      } else if (kind === "song" && song) {
        if (cover) {
          setPosting("Checking your cover...");
          uploaded.cover_url = await savePostImage(me, cover.image, { maxEdge: 1000, square: true });
        }
        setPosting("Uploading your song...");
        uploaded.audio_url = await uploadSong(me, song.file);
      }
      setPosting("Posting...");
      const id = await createPost({
        kind,
        caption,
        tags,
        ...(kind === "photo" ? { image_urls: uploaded.image_urls } : {}),
        ...(kind === "song" ? { audio_url: uploaded.audio_url!, audio_title: songTitle.trim(), cover_url: uploaded.cover_url } : {}),
        ...(kind === "video" && video ? { video_url: video.url } : {}),
      });
      onPosted(id);
    } catch (problem) {
      void deletePostFiles(uploaded);
      setError(problem instanceof Error ? problem.message : "Couldn't post. Please try again.");
      setPosting("");
    }
  }

  const close = () => { if (!posting) onCancel(); };

  return (
    <dialog ref={dialogRef} className="cropper post-composer" aria-labelledby="composer-title" onCancel={event => { event.preventDefault(); close(); }}>
      <div className="cropper-head">
        <h2 id="composer-title">New post</h2>
        <button type="button" className="icon-button" onClick={close} disabled={Boolean(posting)} aria-label="Close" title="Close"><Icon name="x" /></button>
      </div>
      <form onSubmit={submit}>
        <div className="composer-kinds" role="radiogroup" aria-label="What are you sharing?">
          {KINDS.map(option => (
            <label key={option.kind} className={kind === option.kind ? "composer-kind is-checked" : "composer-kind"}>
              <input type="radio" name="post-kind" value={option.kind} checked={kind === option.kind} disabled={Boolean(posting)} onChange={() => { setKind(option.kind); setFileError(""); setError(""); }} />
              <Icon name={option.icon} size={18} /> {option.label}
            </label>
          ))}
        </div>
        <p className="cropper-help">{KINDS.find(option => option.kind === kind)?.hint}</p>

        {kind === "photo" && (
          <div className="composer-photos">
            {photos.map((photo, index) => (
              <figure key={photo.key} className="composer-photo">
                {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of the chosen file */}
                <img src={photo.url} alt={`Photo ${index + 1}`} />
                <span className="composer-photo-actions">
                  {index > 0 && <button type="button" className="icon-button" onClick={() => movePhoto(index, -1)} aria-label={`Move photo ${index + 1} earlier`} title="Move earlier"><Icon name="arrow-left" size={14} /></button>}
                  {index < photos.length - 1 && <button type="button" className="icon-button" onClick={() => movePhoto(index, 1)} aria-label={`Move photo ${index + 1} later`} title="Move later"><Icon name="arrow-right" size={14} /></button>}
                  <button type="button" className="icon-button" onClick={() => setPhotos(current => current.filter(item => item.key !== photo.key))} aria-label={`Remove photo ${index + 1}`} title="Remove"><Icon name="x" size={14} /></button>
                </span>
              </figure>
            ))}
            {photos.length < MAX_PHOTOS && (
              <label className="composer-add">
                <Icon name="plus" size={22} />
                <span>{checking ? "Checking..." : photos.length ? "Add more" : "Add photos"}</span>
                <input className="visually-hidden" type="file" accept="image/*" multiple disabled={checking || Boolean(posting)} onChange={event => { void addPhotos(event.target.files); event.target.value = ""; }} />
              </label>
            )}
          </div>
        )}

        {kind === "song" && (
          <div className="composer-song">
            <label className="composer-cover">
              {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of the chosen file */}
              {cover ? <img src={cover.url} alt="Cover" /> : <><Icon name="image" size={22} /><span>Cover <small>Optional</small></span></>}
              <input className="visually-hidden" type="file" accept="image/*" disabled={checking || Boolean(posting)} onChange={event => { void chooseCover(event.target.files?.[0]); event.target.value = ""; }} />
            </label>
            <div className="composer-song-fields">
              <label className="button button-outline button-sm composer-song-file">
                <Icon name="music" size={16} /> {song ? "Choose a different file" : checking ? "Checking..." : "Choose a song file"}
                <input className="visually-hidden" type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg,.flac" disabled={checking || Boolean(posting)} onChange={event => { void chooseSong(event.target.files?.[0]); event.target.value = ""; }} />
              </label>
              {song && <p className="composer-song-meta">{song.file.name} · {formatLength(song.duration)}</p>}
              {song && <audio controls src={song.url} className="composer-audio" />}
              <label className="report-details">
                Song title
                <input className="picker-input" maxLength={100} value={songTitle} onChange={event => setSongTitle(event.target.value)} placeholder="What's it called?" aria-invalid={flagged.title || undefined} required />
                {flagged.title && <span className="field-error" role="alert">{blockedLanguageMessage}</span>}
              </label>
              {cover && <button type="button" className="button button-ghost button-sm" onClick={() => setCover(null)}>Remove cover</button>}
            </div>
          </div>
        )}

        {kind === "video" && (
          <div className="composer-video">
            <label className="report-details">
              Video link
              <input className="picker-input" type="url" inputMode="url" value={videoInput} onChange={event => setVideoInput(event.target.value)} placeholder="https://www.youtube.com/watch?v=..." aria-invalid={(videoInput.trim() && !video) || undefined} aria-describedby="video-hint" />
            </label>
            {videoInput.trim() && !video
              ? <p className="field-error" id="video-hint" role="alert">That doesn&apos;t look like a YouTube or Vimeo video link.</p>
              : <p className="cropper-help" id="video-hint">Make sure the video is public or unlisted so others can watch it.</p>}
            {video && (
              <div className="composer-video-preview">
                <iframe src={video.embed} title="Video preview" allow="encrypted-media; picture-in-picture; fullscreen" loading="lazy" referrerPolicy="strict-origin-when-cross-origin" />
              </div>
            )}
          </div>
        )}

        {fileError && <p className="field-error" role="alert">{fileError}</p>}

        <label className="report-details">
          Caption <span className="optional-label">Optional</span>
          <textarea rows={3} maxLength={CAPTION_LIMIT} value={caption} onChange={event => setCaption(event.target.value)} placeholder="Tell people about it: the gear, the band, the story behind it..." aria-invalid={flagged.caption || undefined} />
          {flagged.caption ? <span className="field-error" role="alert">{blockedLanguageMessage}</span> : caption.length > CAPTION_LIMIT - 200 && <small>{caption.length}/{CAPTION_LIMIT}</small>}
        </label>

        <PostTags me={me} instruments={instruments} genres={genres} onInstruments={setInstruments} onGenres={setGenres} />

        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="cropper-actions">
          <span className="composer-status" role="status" aria-live="polite">{posting}</span>
          <button type="button" className="button button-ghost" onClick={close} disabled={Boolean(posting)}>Cancel</button>
          <button className="button button-primary" disabled={!canPost}>{posting ? "Posting..." : "Share"}</button>
        </div>
      </form>
    </dialog>
  );
}
