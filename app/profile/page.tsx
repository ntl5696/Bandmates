"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { blockedLanguageMessage, containsBlockedLanguage } from "../../lib/moderation";
import { isKnownMusicTerm } from "../../lib/music-terms";
import { precheckImage } from "../../lib/image-precheck";
import { checkImageFile, deleteUnusedImage, loadImage, photoIdOf, saveProfileImage, sourceUrlFor, type ImageKind } from "../../lib/profile-images";
import { supabase } from "../../lib/supabase";
import { useUser } from "../../lib/useUser";
import Avatar, { Cover, toneFor } from "../Avatar";
import Icon from "../Icon";
import ImageCropper from "../ImageCropper";
import LocationInput from "../LocationInput";
import ProfileCard from "../ProfileCard";
import TagPicker from "../TagPicker";
import { cleanUsername, nextUsernameChange, PROFILE_SAVED_EVENT, profileHref, USERNAME_COOLDOWN_DAYS, USERNAME_MAX, usernameProblem, type Profile, type ProfileSavedDetail } from "../../lib/profiles";
import { forgetProfile } from "../../lib/profile-cache";

type ProfileForm = {
  username: string;
  name: string;
  show_name: boolean;
  area: string;
  instruments: string[];
  genres: string[];
  looking_for: string;
  clip_url: string;
  is_adult: boolean;
  avatar_url: string | null;
  banner_url: string | null;
  latitude: number | null;
  longitude: number | null;
  show_on_map: boolean;
};

type Images = Pick<ProfileForm, "avatar_url" | "banner_url">;
const imageField = (kind: ImageKind) => (kind === "avatar" ? "avatar_url" : "banner_url");

const blank: ProfileForm = { username: "", name: "", show_name: true, area: "", instruments: [], genres: [], looking_for: "", clip_url: "", is_adult: false, avatar_url: null, banner_url: null, latitude: null, longitude: null, show_on_map: false };

const INSTRUMENTS = ["vocals", "guitar", "bass", "drums", "keys", "piano", "violin", "saxophone", "trumpet", "production"];
const GENRES = ["rock", "indie", "pop", "jazz", "soul", "r&b", "hip hop", "electronic", "folk", "metal", "punk", "country"];

export default function ProfilePage() {
  const user = useUser();
  const [form, setForm] = useState(blank);
  const [status, setStatus] = useState("loading");
  const [message, setMessage] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  // The location has to come from the place list. A location already saved on the profile counts.
  const [areaPicked, setAreaPicked] = useState(false);
  // Whether the database has the map setting yet (supabase/map.sql), so saving works before it's run.
  const [hasMapSetting, setHasMapSetting] = useState(false);
  // The username already saved, and whether a new one is free.
  const [savedUsername, setSavedUsername] = useState("");
  // When the username was last changed: it can change once every 14 days.
  const [usernameChangedAt, setUsernameChangedAt] = useState<string | null>(null);
  const [usernameStatus, setUsernameStatus] = useState<"idle" | "checking" | "available" | "taken" | "error">("idle");
  const [showAreaError, setShowAreaError] = useState(false);
  // Pictures already on the saved profile, so replaced ones can be cleaned up after saving.
  const [savedImages, setSavedImages] = useState<Images>({ avatar_url: null, banner_url: null });
  const [uploading, setUploading] = useState<ImageKind | null>(null);
  const [imageNote, setImageNote] = useState("");
  const [imageError, setImageError] = useState("");
  const [cropping, setCropping] = useState<{ kind: ImageKind; src: string; photoId: string | null } | null>(null);

  useEffect(() => {
    if (!user) return;

    let stale = false;
    Promise.all([
      supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
      // Your real name, kept here too so it's remembered while it's hidden (account.sql).
      supabase.from("profile_private").select("full_name").eq("id", user.id).maybeSingle(),
    ]).then(([{ data, error }, hidden]) => {
      if (stale) return;
      if (error) {
        setMessage(error.message);
        setStatus("error");
        return;
      }
      if (data) {
        setForm({
          username: data.username ?? "",
          name: hidden.data?.full_name || data.name,
          show_name: data.show_name ?? true,
          area: data.area,
          instruments: data.instruments ?? [],
          genres: data.genres ?? [],
          looking_for: data.looking_for,
          clip_url: data.clip_url ?? "",
          is_adult: data.is_adult,
          avatar_url: data.avatar_url ?? null,
          banner_url: data.banner_url ?? null,
          latitude: data.latitude ?? null,
          longitude: data.longitude ?? null,
          show_on_map: data.show_on_map ?? false,
        });
        setSavedImages({ avatar_url: data.avatar_url ?? null, banner_url: data.banner_url ?? null });
        setAreaPicked(Boolean(data.area));
        setHasMapSetting("show_on_map" in data);
        setSavedUsername(data.username ?? "");
        setUsernameChangedAt(data.username_changed_at ?? null);
      }
      setStatus("ready");
    });

    return () => { stale = true; };
  }, [user]);

  // Check that a new username is free, shortly after typing stops.
  const wantedUsername = form.username;
  const usernameToCheck = user && wantedUsername && wantedUsername !== savedUsername && !usernameProblem(wantedUsername) ? wantedUsername : "";
  useEffect(() => {
    if (!usernameToCheck || !user) return;
    let stale = false;
    const timer = setTimeout(async () => {
      setUsernameStatus("checking");
      // Also counts usernames someone gave up in the last 14 days, which are held for them.
      const held = await supabase.rpc("username_available", { handle: usernameToCheck });
      if (stale) return;
      if (!held.error && typeof held.data === "boolean") { setUsernameStatus(held.data ? "available" : "taken"); return; }
      const { data, error } = await supabase.from("profiles").select("id").eq("username", usernameToCheck).neq("id", user.id).limit(1);
      if (stale) return;
      setUsernameStatus(error ? "error" : data.length ? "taken" : "available");
    }, 350);
    return () => { stale = true; clearTimeout(timer); };
  }, [usernameToCheck, user]);

  // Quick in-browser check, then the reposition window. The server checks again on upload.
  async function chooseImage(kind: ImageKind, file: File | undefined) {
    if (!file) return;
    setImageError("");
    setImageNote("");
    let src = "";
    try {
      checkImageFile(file);
      src = URL.createObjectURL(file);
      setUploading(kind);
      setImageNote("Checking your picture...");
      const problem = await precheckImage(await loadImage(src));
      if (problem) throw new Error(problem);
      setImageNote("");
      setCropping({ kind, src, photoId: null });
    } catch (error) {
      if (src) URL.revokeObjectURL(src);
      setImageNote("");
      setImageError(error instanceof Error ? error.message : "Please choose an image file.");
    } finally {
      setUploading(null);
    }
  }

  // Opens the reposition window with the whole original photo behind the current picture.
  async function adjustImage(kind: ImageKind) {
    const url = form[imageField(kind)];
    if (!url || !user) return;
    setImageError("");
    setCropping({ kind, src: await sourceUrlFor(user.id, url), photoId: photoIdOf(url) });
  }

  function closeCropper() {
    if (cropping?.src.startsWith("blob:")) URL.revokeObjectURL(cropping.src);
    setCropping(null);
  }

  // Errors are thrown back to the reposition window, which shows them.
  async function applyCrop(crop: Blob, source: HTMLImageElement) {
    if (!user || !cropping) return;
    const { kind, photoId } = cropping;
    const field = imageField(kind);
    setUploading(kind);
    try {
      const url = await saveProfileImage(user.id, kind, crop, photoId ? { photoId } : { source });
      const previous = form[field];
      setForm(current => ({ ...current, [field]: url }));
      // A picture made earlier in this visit but never saved isn't needed anymore.
      void deleteUnusedImage(previous, [url, savedImages[field]]);
      setImageNote(`${kind === "avatar" ? "Profile picture" : "Banner"} updated. Save your profile to keep it.`);
      closeCropper();
    } finally {
      setUploading(null);
    }
  }

  function removeImage(kind: ImageKind) {
    const field = imageField(kind);
    void deleteUnusedImage(form[field], [savedImages[field]]);
    setForm(current => ({ ...current, [field]: null }));
    setImageError("");
    setImageNote(`${kind === "avatar" ? "Profile picture" : "Banner"} removed. Save your profile to keep the change.`);
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) return;
    if (!areaPicked) {
      setMessage("");
      setShowAreaError(true);
      setSaveError("Choose your city from the list before saving.");
      document.getElementById("profile-area")?.focus();
      return;
    }
    if (unknownTags.length) {
      setMessage("");
      setSaveError(`Uncheck ${unknownTags.map(tag => `"${tag}"`).join(", ")} before saving. Only real instruments and genres can be on your profile.`);
      return;
    }
    if (uploading) {
      setSaveError("Wait for your picture to finish uploading, then save.");
      return;
    }
    const usernameError = usernameProblem(form.username);
    if (usernameError || (form.username !== savedUsername && usernameStatus === "taken")) {
      setMessage("");
      setSaveError(usernameError ?? `@${form.username} is taken. Try another username.`);
      document.getElementById("profile-username")?.focus();
      return;
    }
    if (hasBlockedLanguage) {
      setMessage("");
      setSaveError("Your profile has language we don't allow. Please change the highlighted parts before saving.");
      return;
    }
    setSaving(true);
    setMessage("");
    setSaveError("");
    try {
      const { show_on_map, ...details } = form;
      const realName = form.name.trim();
      const { error } = await supabase.from("profiles").upsert({
        ...details,
        // A hidden name isn't stored on the public profile at all.
        name: form.show_name ? realName : "",
        ...(show_on_map || hasMapSetting ? { show_on_map } : {}),
        id: user.id,
        clip_url: form.clip_url.trim() || null,
        updated_at: new Date().toISOString(),
      });
      const kept = error ? null : await supabase.from("profile_private").upsert({ id: user.id, full_name: realName, updated_at: new Date().toISOString() });
      if (!error && kept?.error) {
        setSaveError(/profile_private/.test(kept.error.message)
          ? "Usernames and privacy aren't set up in the database yet. Run supabase/account.sql in the Supabase SQL Editor."
          : kept.error.message);
      } else if (error) {
        setSaveError(error.hint === "username_cooldown" || error.hint === "username_held"
          ? error.message
          : error.code === "23505" && /username/.test(error.message)
          ? `@${form.username} is taken. Try another username.`
          : /username|show_name|private_account|profiles_name_check/.test(error.message)
            ? "Usernames and privacy aren't set up in the database yet. Run supabase/account.sql in the Supabase SQL Editor."
            : /avatar_url|banner_url/.test(error.message)
          ? "Profile pictures aren't set up in the database yet. Run supabase/profile-images.sql in the Supabase SQL Editor."
          : /latitude|longitude/.test(error.message)
            ? "City locations aren't set up in the database yet. Run supabase/friends.sql in the Supabase SQL Editor."
            : /show_on_map/.test(error.message)
              ? "The musicians map isn't set up in the database yet. Run supabase/map.sql in the Supabase SQL Editor."
              : error.message);
      } else {
        setMessage("Your profile is saved. Go meet some musicians.");
        if (savedUsername && form.username !== savedUsername) setUsernameChangedAt(new Date().toISOString());
        setSavedUsername(form.username);
        setImageNote("");
        // Pictures that were replaced or removed are no longer used anywhere.
        for (const field of ["avatar_url", "banner_url"] as const) {
          void deleteUnusedImage(savedImages[field], [form[field]]);
        }
        setSavedImages({ avatar_url: form.avatar_url, banner_url: form.banner_url });
        forgetProfile(user.id);
        window.dispatchEvent(new CustomEvent<ProfileSavedDetail>(PROFILE_SAVED_EVENT, { detail: { name: form.username, avatar_url: form.avatar_url, username: form.username } }));
      }
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not save your profile. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  // Checked as you type, so problems show up right away instead of only on save.
  const flagged = {
    username: containsBlockedLanguage(form.username),
    name: containsBlockedLanguage(form.name),
    area: containsBlockedLanguage(form.area),
    looking_for: containsBlockedLanguage(form.looking_for),
    tags: [...form.instruments, ...form.genres].some(containsBlockedLanguage),
  };
  const hasBlockedLanguage = Object.values(flagged).some(Boolean);
  // Tags saved before the instrument and genre lists existed may not be real ones.
  const unknownTags = [
    ...form.instruments.filter(tag => !isKnownMusicTerm(tag, "instrument")),
    ...form.genres.filter(tag => !isKnownMusicTerm(tag, "genre")),
  ];
  const fieldError = (show: boolean, id: string) => show ? <span className="field-error" id={id} role="alert">{blockedLanguageMessage}</span> : null;

  if (user === null) {
    return <section className="gated-state"><span className="badge"><Icon name="sparkle" size={14} /> Your profile, your sound</span><h1>Come on <span>in.</span></h1><p>Sign in to introduce yourself to musicians around the world.</p><Link className="button button-primary" href="/login">Sign in to continue <Icon name="arrow-right" /></Link></section>;
  }
  if (user === undefined || status === "loading") return <p className="page-loading" role="status">Loading your profile...</p>;
  if (status === "error") return <p className="error-state" role="alert">Couldn&apos;t load your profile: {message}</p>;

  const usernameIssue = form.username ? usernameProblem(form.username) : null;
  const nextChange = savedUsername ? nextUsernameChange(usernameChangedAt) : null;
  const dateFormat: Intl.DateTimeFormatOptions = { month: "long", day: "numeric", year: "numeric" };
  const usernameNote = nextChange
    ? { text: `You changed your username recently. You can change it again on ${nextChange.toLocaleDateString(undefined, dateFormat)}.`, error: false }
    : !form.username
    ? { text: "Letters, numbers, periods and underscores. This is how people find you.", error: false }
    : usernameIssue
      ? { text: usernameIssue, error: true }
      : form.username === savedUsername
        ? { text: savedUsername ? `This is your username. Your profile link is /musicians/${savedUsername}. You can change it once every ${USERNAME_COOLDOWN_DAYS} days.` : "This is your username.", error: false }
        : usernameStatus === "taken"
          ? { text: `@${form.username} is taken.`, error: true }
          : usernameStatus === "available"
            ? { text: savedUsername ? `@${form.username} is available. Once you save, you can't change it again for ${USERNAME_COOLDOWN_DAYS} days, and @${savedUsername} is held for you for ${USERNAME_COOLDOWN_DAYS} days.` : `@${form.username} is available.`, error: false }
            : usernameStatus === "error"
              ? { text: "Couldn't check that username right now. You can still try saving.", error: false }
              : { text: "Checking...", error: false };

  const preview: Profile = {
    id: user.id,
    username: form.username || "your_username",
    name: form.name.trim(),
    show_name: form.show_name,
    area: form.area.trim() || "Your city",
    instruments: form.instruments,
    genres: form.genres,
    looking_for: form.looking_for.trim(),
    clip_url: form.clip_url.trim() || null,
    avatar_url: form.avatar_url,
    banner_url: form.banner_url,
  };

  const fileInput = (kind: ImageKind) => (
    <input
      className="visually-hidden"
      type="file"
      accept="image/*"
      disabled={uploading !== null}
      onChange={event => { void chooseImage(kind, event.target.files?.[0]); event.target.value = ""; }}
    />
  );

  return (
    <section className="profile-page">
      <div className="page-heading">
        <div><h1>Edit profile</h1><p>Give future bandmates a feel for your sound and what you&apos;re looking for.</p></div>
        <Link className="button button-outline button-sm" href={profileHref({ id: user.id, username: savedUsername })}><Icon name="user" size={16} /> View public profile</Link>
      </div>
      <div className="profile-layout">
        <form className="profile-form" onSubmit={save}>
          <section className="panel">
            <div className="form-section-heading"><h2>Photos</h2><p>A picture and banner help people recognize you.</p></div>
            <div className={`photo-editor ${toneFor(user.id)}`}>
              <div className="photo-banner">
                <Cover className="photo-banner-image" src={form.banner_url} />
                {uploading === "banner" && <span className="photo-busy">Checking...</span>}
                <div className="photo-banner-actions">
                  <label className="button button-sm photo-overlay-button"><Icon name="camera" size={16} /> {form.banner_url ? "Change banner" : "Add banner"}{fileInput("banner")}</label>
                  {form.banner_url && <button type="button" className="button button-sm photo-overlay-button" onClick={() => adjustImage("banner")}><Icon name="move" size={16} /> Adjust</button>}
                  {form.banner_url && <button type="button" className="icon-button photo-overlay-button" onClick={() => removeImage("banner")} aria-label="Remove banner" title="Remove banner"><Icon name="trash" size={16} /></button>}
                </div>
              </div>
              <div className="photo-avatar-row">
                <div className="photo-avatar">
                  <Avatar name={form.username || form.name || user.email || "?"} seed={user.id} src={form.avatar_url} size="xl" />
                  {uploading === "avatar" && <span className="photo-busy photo-busy-round">Checking...</span>}
                </div>
                <div className="photo-avatar-actions">
                  <label className="button button-outline button-sm"><Icon name="camera" size={16} /> {form.avatar_url ? "Change picture" : "Add picture"}{fileInput("avatar")}</label>
                  {form.avatar_url && <button type="button" className="button button-outline button-sm" onClick={() => adjustImage("avatar")}><Icon name="move" size={16} /> Adjust</button>}
                  {form.avatar_url && <button type="button" className="button button-ghost button-sm" onClick={() => removeImage("avatar")}><Icon name="trash" size={16} /> Remove</button>}
                </div>
              </div>
            </div>
            <p className={imageError ? "field-error" : "photo-note"} role={imageError ? "alert" : "status"} aria-live="polite">{imageError || imageNote || "JPG, PNG, or WebP. Pictures are checked for inappropriate content before they go live."}</p>
          </section>
          <section className="panel">
            <div className="form-section-heading"><h2>The basics</h2><p>Help people put a name and a place to your sound.</p></div>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="profile-username">Username</label>
                <div className="username-input"><span aria-hidden="true">@</span><input id="profile-username" readOnly={Boolean(nextChange)} required minLength={3} maxLength={USERNAME_MAX} autoComplete="username" autoCapitalize="none" spellCheck={false} aria-invalid={flagged.username || Boolean(usernameNote.error) || undefined} aria-describedby="username-hint" value={form.username} onChange={event => { const username = cleanUsername(event.target.value); setForm(current => ({ ...current, username })); setUsernameStatus("idle"); }} placeholder="your_username" /></div>
                {flagged.username ? fieldError(true, "username-hint") : <small id="username-hint" className={usernameNote.error ? "field-error" : undefined} role={usernameNote.error ? "alert" : undefined}>{usernameNote.text}</small>}
              </div>
              <div className="field">
                <label htmlFor="profile-name">Name</label>
                <input id="profile-name" maxLength={60} autoComplete="name" aria-invalid={flagged.name || undefined} aria-describedby={flagged.name ? "name-error" : "name-hint"} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} placeholder="Your real name (optional)" />
                {flagged.name ? fieldError(true, "name-error") : <small id="name-hint">Shown under your username, if you want.</small>}
              </div>
              <div className="field map-toggle">
                <label className="consent-label"><input type="checkbox" checked={form.show_name} onChange={event => setForm(current => ({ ...current, show_name: event.target.checked }))} aria-describedby="show-name-hint" /><span>Show my name on my profile</span></label>
                <small id="show-name-hint">{form.show_name ? "People see your name under your username." : "Only your username shows. Your name stays private, even from other members."}</small>
              </div>
              <div className="field"><label htmlFor="profile-area">City, region, or country</label><LocationInput id="profile-area" value={form.area} onChange={area => { setForm(current => ({ ...current, area, latitude: null, longitude: null })); setAreaPicked(false); }} onSelect={place => { setForm(current => ({ ...current, area: place.label, latitude: place.latitude, longitude: place.longitude })); setAreaPicked(true); setShowAreaError(false); setSaveError(""); }} invalid={flagged.area || (showAreaError && !areaPicked)} describedBy={flagged.area ? "area-error" : showAreaError && !areaPicked ? "area-pick-error" : "area-hint"} />{fieldError(flagged.area, "area-error")}{!flagged.area && (showAreaError && !areaPicked ? <span className="field-error" id="area-pick-error" role="alert">Pick your city from the list that appears as you type.</span> : <small id="area-hint">{areaPicked ? "Looks good." : "Start typing, then pick your city from the list."}</small>)}</div>
              <div className="field map-toggle">
                <label className="consent-label"><input type="checkbox" checked={form.show_on_map} onChange={event => setForm(current => ({ ...current, show_on_map: event.target.checked }))} aria-describedby="map-toggle-hint" /><span>Show my city on the map</span></label>
                <small id="map-toggle-hint">{form.show_on_map && form.latitude == null ? "Pick your city from the list above so we can put it on the map." : "Puts a pin on your city in Discover. Only your city shows, never your address. Off unless you turn it on."}</small>
              </div>
            </div>
          </section>
          <section className="panel">
            <div className="form-section-heading"><h2>Your sound</h2><p>What do you play? What do you love listening to?</p></div>
            <TagPicker legend="Instruments" kind="instrument" hint="Check everything you play, or type to find more." options={INSTRUMENTS} selected={form.instruments} onChange={instruments => setForm({ ...form, instruments })} addPlaceholder="Another instrument, e.g. cello" />
            <TagPicker legend="Genres" kind="genre" hint="Check the genres you love, or type to find more." options={GENRES} selected={form.genres} onChange={genres => setForm({ ...form, genres })} addPlaceholder="Another genre, e.g. shoegaze" />
            {flagged.tags && <p className="field-error" role="alert">One of your instruments or genres has language we don&apos;t allow. Uncheck it to remove it.</p>}
            {!flagged.tags && unknownTags.length > 0 && <p className="field-error" role="alert">{unknownTags.map(tag => `"${tag}"`).join(", ")} {unknownTags.length === 1 ? "isn't a" : "aren't"} recognized {unknownTags.length === 1 ? "instrument or genre" : "instruments or genres"}. Uncheck {unknownTags.length === 1 ? "it" : "them"} to save your profile.</p>}
          </section>
          <section className="panel">
            <div className="form-section-heading"><h2>About you</h2><p>Who you&apos;re hoping to meet, and something you&apos;ve made.</p></div>
            <label>Who are you hoping to find?<textarea maxLength={500} rows={4} aria-invalid={flagged.looking_for || undefined} aria-describedby={flagged.looking_for ? "looking-error" : undefined} value={form.looking_for} onChange={event => setForm({ ...form, looking_for: event.target.value })} placeholder="A bassist for a new project? Someone to trade demos with? Tell us..." />{fieldError(flagged.looking_for, "looking-error")}<small>{form.looking_for.length}/500</small></label>
            <label>Link to something you&apos;ve made <span className="optional-label">Optional</span><input type="url" pattern="https://.*" value={form.clip_url} onChange={event => setForm({ ...form, clip_url: event.target.value })} placeholder="https://..." /><small>Share a song, video, or demo. Use a public https link.</small></label>
            <label className="consent-label"><input type="checkbox" required checked={form.is_adult} onChange={event => setForm({ ...form, is_adult: event.target.checked })} /><span>I confirm I am 18 or older.</span></label>
          </section>
          <div className="save-row"><p className={saveError ? "error-state" : "form-note"} role={saveError ? "alert" : "status"} aria-live="polite">{saveError || message}</p><button className="button button-primary" disabled={saving}>{saving ? "Saving..." : "Save profile"} <Icon name="check" /></button></div>
        </form>
        {cropping && <ImageCropper key={cropping.src} kind={cropping.kind} src={cropping.src} onCancel={closeCropper} onApply={applyCrop} />}
        <aside className="profile-preview" aria-label="Preview of your profile card">
          <span className="preview-label">Live preview</span>
          <ProfileCard profile={preview} preview />
        </aside>
      </div>
    </section>
  );
}
