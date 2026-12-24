"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Avatar, { Cover, toneFor } from "./Avatar";
import BlockMember from "./BlockMember";
import FriendButton from "./FriendButton";
import Icon from "./Icon";
import ProfileFriends from "./ProfileFriends";
import ProfileStats from "./ProfileStats";
import ProfilePosts from "./posts/ProfilePosts";
import ReportProfile from "./ReportProfile";
import { myBlocks, unblockMember, type BlockedMember } from "../lib/blocks";
import { supabase } from "../lib/supabase";
import { useUser } from "../lib/useUser";
import { handleOf, isProfileId, profileHref, realNameOf, type Profile } from "../lib/profiles";

export default function MusicianProfile({ id }: { id: string }) {
  const user = useUser();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [status, setStatus] = useState("loading");
  const [shareNote, setShareNote] = useState("");
  const [blocked, setBlocked] = useState<BlockedMember | null>(null);
  const [unblocking, setUnblocking] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (user === undefined) return;
    if (!user) return;

    let stale = false;
    // Links can use the profile's id or its username (/musicians/maya.lopez), like Instagram.
    const wanted = decodeURIComponent(id).replace(/^@/, "").toLowerCase();
    (async () => {
      const byId = isProfileId(wanted);
      let { data, error } = await supabase.from("profiles").select("*").eq(byId ? "id" : "username", wanted).maybeSingle();
      // Not someone's username now? It may be one they gave up recently: follow it to them.
      let personId: unknown = byId ? wanted : null;
      if (!error && !data && !byId) {
        ({ data: personId } = await supabase.rpc("resolve_username", { handle: wanted }));
        if (typeof personId === "string") ({ data, error } = await supabase.from("profiles").select("*").eq("id", personId).maybeSingle());
      }
      // The database hides people you've blocked. Say so, instead of "not found".
      const block = !error && !data && personId
        ? (await myBlocks().catch(() => [])).find(person => person.id === personId) ?? null
        : null;
      if (stale) return;
      setBlocked(block);
      if (error) {
        setStatus(error.message);
        return;
      }
      setProfile(data);
      setStatus(data ? "ready" : block ? "blocked" : "not-found");
      // Show the address with their current username, so it's the one people copy and share.
      if (data?.username && wanted !== data.username) window.history.replaceState(null, "", profileHref(data));
    })();

    return () => { stale = true; };
  }, [id, user, attempt]);

  async function unblock() {
    if (!blocked) return;
    setUnblocking(true);
    try {
      await unblockMember(blocked.id);
      setStatus("loading");
      setAttempt(attempt + 1);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Couldn't unblock them.");
    } finally {
      setUnblocking(false);
    }
  }

  async function share() {
    const url = profile ? new URL(profileHref(profile), window.location.origin).href : window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: `${handleOf(profile)} on Bandmates`, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setShareNote("Link copied");
    } catch (error) {
      // Closing the share sheet is not an error worth showing.
      if (error instanceof Error && error.name === "AbortError") return;
      setShareNote("Couldn't copy the link");
    }
    setTimeout(() => setShareNote(""), 2500);
  }

  if (user === null) {
    return <section className="gated-state"><span className="badge"><Icon name="sparkle" size={14} /> Meet the music community</span><h1>Find your <span>people.</span></h1><p>Sign in to browse musicians and hear what they&apos;re working on.</p><Link className="button button-primary" href="/login">Sign in to continue <Icon name="arrow-right" /></Link></section>;
  }
  if (user === undefined || status === "loading") return <p className="page-loading" role="status">Finding this musician...</p>;
  if (status === "blocked" && blocked) {
    return (
      <section className="empty-state not-found">
        <span className="empty-icon" aria-hidden="true"><Icon name="block" size={22} /></span>
        <h1>You blocked {handleOf(blocked, "this member")}.</h1>
        <p>You can&apos;t see or contact each other. If you unblock them, you won&apos;t be friends again automatically.</p>
        <div className="blocked-actions">
          <button type="button" className="button button-primary button-sm" disabled={unblocking} onClick={() => void unblock()}>{unblocking ? "Unblocking..." : "Unblock"}</button>
          <ReportProfile profileId={blocked.id} profileName={handleOf(blocked, "this member")} />
        </div>
      </section>
    );
  }
  if (status === "not-found") return <section className="empty-state not-found"><span className="empty-icon" aria-hidden="true"><Icon name="music" size={22} /></span><h1>We can&apos;t find that profile.</h1><p>It may have been removed or the link may be out of date.</p><Link className="button button-primary button-sm" href="/discover">Back to discover</Link></section>;
  if (status !== "ready" || !profile) return <p className="error-state" role="alert">Couldn&apos;t load this profile: {status}</p>;

  const own = user?.id === profile.id;

  return (
    <section className="member-page">
      <Link className="back-link" href="/discover"><Icon name="arrow-left" size={16} /> All musicians</Link>
      <article className={`member-profile ${toneFor(profile.id)}`}>
        <Cover className="member-cover" src={profile.banner_url} />
        <div className="member-head">
          <Avatar name={handleOf(profile)} seed={profile.id} src={profile.avatar_url} size="xl" />
          <div className="member-actions">
            {profile.clip_url && <a className="button button-primary button-sm" href={profile.clip_url} target="_blank" rel="noopener noreferrer"><Icon name="play" size={16} /> Listen</a>}
            {own && <Link className="button button-outline button-sm" href="/profile"><Icon name="edit" size={16} /> Edit profile</Link>}
            {!own && user && <FriendButton me={user.id} profileId={profile.id} profileName={handleOf(profile)} />}
            {!own && <ReportProfile profileId={profile.id} profileName={handleOf(profile)} />}
            {!own && <BlockMember profileId={profile.id} profileName={handleOf(profile)} onBlocked={() => {
              setBlocked({ id: profile.id, username: profile.username ?? null, name: profile.name, avatar_url: profile.avatar_url ?? null, created_at: new Date().toISOString() });
              setStatus("blocked");
            }} />}
            <button type="button" className="icon-button icon-button-outline" onClick={share} aria-label="Share this profile" title="Share"><Icon name="share" /></button>
          </div>
        </div>
        <div className="member-intro">
          <h1>{handleOf(profile)}{profile.private_account && <span className="private-badge" title="Private account: only friends see their posts"><Icon name="lock" size={16} /><span className="visually-hidden">Private account</span></span>}</h1>
          {realNameOf(profile) && <p className="member-real-name">{realNameOf(profile)}</p>}
          <p className="musician-location"><Icon name="pin" size={15} /> {profile.area}</p>
          <ProfileStats profileId={profile.id} />
          <p className="share-note" role="status" aria-live="polite">{shareNote}</p>
        </div>
      </article>

      <div className="member-sections">
        {profile.looking_for && <section className="panel"><h2>Looking for</h2><p className="member-looking">{profile.looking_for}</p></section>}
        {profile.instruments.length > 0 && <section className="panel"><h2>Plays</h2><div className="tag-row">{profile.instruments.map(item => <span className="tag" key={item}>{item}</span>)}</div></section>}
        {profile.genres.length > 0 && <section className="panel"><h2>Into</h2><p className="hashtags">{profile.genres.map(genre => <span key={genre}>#{genre.replace(/\s+/g, "")}</span>)}</p></section>}
        {user && <ProfilePosts authorId={profile.id} me={user.id} name={handleOf(profile)} isPrivate={Boolean(profile.private_account)} />}
        <ProfileFriends profileId={profile.id} own={own} />
      </div>
    </section>
  );
}
