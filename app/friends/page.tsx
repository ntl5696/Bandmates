"use client";

import { handleOf } from "../../lib/profiles";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import FriendRequestDialog from "../FriendRequestDialog";
import Icon from "../Icon";
import PersonTile, { PersonTileSkeleton } from "../PersonTile";
import { supabase } from "../../lib/supabase";
import { useUser } from "../../lib/useUser";
import type { Profile } from "../../lib/profiles";
import {
  acceptFriendRequest, dismissSuggestion, dismissedSuggestions, distanceBetween, formatDistance, friendshipErrorMessage,
  mutualFriendCounts, mutualNote, myFriendships, nearbyNote, otherPerson, removeFriendship, sendFriendRequest, usesMiles,
  type Friendship, type NearbyProfile,
} from "../../lib/friends";

const PAGE_SIZE = 24;

type Tab = "suggestions" | "requests" | "friends";
type Status = "loading" | "ready" | "no-profile" | { error: string };

/** "just now", "5m", "3h", "2d", "4w": how long ago a request was sent. */
function ago(iso: string) {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}h`;
  if (minutes < 60 * 24 * 7) return `${Math.round(minutes / 1440)}d`;
  return `${Math.round(minutes / 10080)}w`;
}

export default function FriendsPage() {
  const user = useUser();
  const [status, setStatus] = useState<Status>("loading");
  const [tab, setTab] = useState<Tab>("suggestions");
  const [me, setMe] = useState<Profile | null>(null);
  const [friendships, setFriendships] = useState<Friendship[]>([]);
  const [people, setPeople] = useState<Map<string, Profile>>(new Map());
  const [mutual, setMutual] = useState<Map<string, number>>(new Map());
  const [nearby, setNearby] = useState<NearbyProfile[]>([]);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [asking, setAsking] = useState<NearbyProfile | null>(null);
  const [note, setNote] = useState("");
  const [actionError, setActionError] = useState("");
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ suggestions: null, requests: null, friends: null });

  useEffect(() => {
    if (!user) return;
    let stale = false;

    (async () => {
      const [mine, links, suggestions] = await Promise.all([
        supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
        myFriendships(user.id),
        supabase.rpc("nearby_musicians", { result_limit: PAGE_SIZE, result_offset: 0 }),
      ]);
      if (stale) return;
      const failed = mine.error ?? links.error ?? suggestions.error;
      if (failed) return setStatus({ error: friendshipErrorMessage(failed) });
      if (!mine.data) return setStatus("no-profile");

      const rows = (links.data ?? []) as Friendship[];
      const ids = [...new Set(rows.map(row => otherPerson(row, user.id)))];
      const [others, counts] = await Promise.all([
        ids.length ? supabase.from("profiles").select("*").in("id", ids) : Promise.resolve({ data: [], error: null }),
        mutualFriendCounts(ids),
      ]);
      if (stale) return;
      if (others.error) return setStatus({ error: others.error.message });

      setMe(mine.data);
      setFriendships(rows);
      setPeople(new Map((others.data as Profile[]).map(profile => [profile.id, profile])));
      setMutual(counts);
      const found = (suggestions.data ?? []) as NearbyProfile[];
      setNearby(found);
      setHasMore(found.length === PAGE_SIZE);
      setDismissed(dismissedSuggestions());
      // Open on requests when someone is waiting, like a notification would.
      if (rows.some(row => row.status === "pending" && row.addressee_id === user.id)) setTab("requests");
      setStatus("ready");
    })().catch(error => {
      if (!stale) setStatus({ error: error instanceof Error ? error.message : "Something went wrong. Please try again." });
    });

    return () => { stale = true; };
  }, [user]);

  const miles = usesMiles(me?.area);
  const byPerson = useMemo(() => {
    const map = new Map<string, Friendship>();
    if (user) for (const row of friendships) map.set(otherPerson(row, user.id), row);
    return map;
  }, [friendships, user]);

  const groups = useMemo(() => {
    if (!user) return { friends: [], received: [], sent: [] };
    const withProfile = friendships
      .map(friendship => ({ friendship, profile: people.get(otherPerson(friendship, user.id)) }))
      .filter((entry): entry is { friendship: Friendship; profile: Profile } => Boolean(entry.profile));
    const friends = withProfile.filter(entry => entry.friendship.status === "accepted")
      .map(entry => ({ ...entry, km: distanceBetween(me, entry.profile) }))
      .sort((a, b) => (a.km ?? Infinity) - (b.km ?? Infinity) || handleOf(a.profile).localeCompare(handleOf(b.profile)));
    const pending = withProfile.filter(entry => entry.friendship.status === "pending");
    return {
      friends,
      received: pending.filter(entry => entry.friendship.addressee_id === user.id),
      sent: pending.filter(entry => entry.friendship.requester_id === user.id),
    };
  }, [friendships, people, me, user]);

  const shownFriends = useMemo(() => {
    const wanted = search.trim().toLowerCase();
    return wanted
      ? groups.friends.filter(({ profile }) => `${handleOf(profile)} ${profile.name} ${profile.area} ${profile.instruments.join(" ")}`.toLowerCase().includes(wanted))
      : groups.friends;
  }, [groups.friends, search]);

  async function run(key: string, action: () => Promise<void>) {
    setBusy(current => new Set(current).add(key));
    setActionError("");
    setNote("");
    try {
      await action();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(current => { const next = new Set(current); next.delete(key); return next; });
    }
  }

  // The tile stays where it is and switches to "Cancel request", like on most social sites.
  // Called from the request dialog, which shows any error itself.
  async function add(profile: NearbyProfile, note: string) {
    setActionError("");
    const friendship = await sendFriendRequest(profile.id, note);
    setAsking(null);
    setFriendships(current => [friendship, ...current]);
    setPeople(current => new Map(current).set(profile.id, profile));
    setMutual(current => new Map(current).set(profile.id, profile.mutual_count));
    setNote(`Friend request sent to ${handleOf(profile)}.`);
  }

  const accept = (friendship: Friendship, profile: Profile) => run(friendship.id, async () => {
    const updated = await acceptFriendRequest(friendship.id);
    setFriendships(current => current.map(row => (row.id === updated.id ? updated : row)));
    setNote(`You and ${handleOf(profile)} are now friends.${friendship.message ? " Their note is the first message in your chat." : ""}`);
  });

  const remove = (friendship: Friendship, key: string, done: string) => run(key, async () => {
    await removeFriendship(friendship.id);
    setFriendships(current => current.filter(row => row.id !== friendship.id));
    setNote(done);
  });

  function hide(profile: NearbyProfile) {
    dismissSuggestion(profile.id);
    setDismissed(current => new Set(current).add(profile.id));
    setNote(`${handleOf(profile)} won't be suggested again.`);
  }

  async function loadMore() {
    setLoadingMore(true);
    setActionError("");
    // The server leaves out anyone you've sent a request to since, so don't count them.
    const offset = nearby.filter(person => !byPerson.has(person.id)).length;
    const { data, error } = await supabase.rpc("nearby_musicians", { result_limit: PAGE_SIZE, result_offset: offset });
    setLoadingMore(false);
    if (error) return setActionError(friendshipErrorMessage(error));
    const found = (data ?? []) as NearbyProfile[];
    setNearby(current => [...current, ...found.filter(person => !current.some(shown => shown.id === person.id))]);
    setHasMore(found.length === PAGE_SIZE);
  }

  if (user === null) {
    return (
      <section className="gated-state">
        <span className="badge"><Icon name="sparkle" size={14} /> Your crew starts here</span>
        <h1>Find your <span>bandmates.</span></h1>
        <p>Sign in to add musicians near you as friends.</p>
        <Link className="button button-primary" href="/login">Sign in to continue <Icon name="arrow-right" /></Link>
      </section>
    );
  }

  const heading = (
    <div className="page-heading">
      <div><h1>Friends</h1><p>Connect with musicians near you. Once they accept, you&apos;re friends.</p></div>
    </div>
  );

  if (user === undefined || status === "loading") {
    return (
      <section className="friends-page">
        {heading}
        <p className="visually-hidden" role="status">Loading your friends...</p>
        <div className="person-grid">{Array.from({ length: 8 }, (_, index) => <PersonTileSkeleton key={index} />)}</div>
      </section>
    );
  }
  if (typeof status === "object") return <section className="friends-page">{heading}<p className="error-state" role="alert">Couldn&apos;t load your friends: {status.error}</p></section>;
  if (status === "no-profile") {
    return (
      <section className="friends-page">
        {heading}
        <div className="empty-state">
          <span className="empty-icon" aria-hidden="true"><Icon name="user" size={22} /></span>
          <h3>Make your profile first</h3>
          <p>Add your city to your profile so we can show you musicians nearby, and so they can add you back.</p>
          <Link className="button button-primary button-sm" href="/profile">Create your profile</Link>
        </div>
      </section>
    );
  }

  const tabs: { id: Tab; label: string; count?: number; alert?: boolean }[] = [
    { id: "suggestions", label: "Suggestions" },
    { id: "requests", label: "Requests", count: groups.received.length, alert: groups.received.length > 0 },
    { id: "friends", label: "Your friends", count: groups.friends.length },
  ];

  function onTabKey(event: React.KeyboardEvent, index: number) {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = tabs[(index + step + tabs.length) % tabs.length].id;
    setTab(next);
    tabRefs.current[next]?.focus();
  }

  const suggestions = nearby.filter(person => !dismissed.has(person.id) && byPerson.get(person.id)?.status !== "accepted");
  const city = me?.area.split(",")[0];

  return (
    <section className="friends-page">
      {heading}

      <div className="friends-tabs" role="tablist" aria-label="Friends">
        {tabs.map((item, index) => (
          <button
            key={item.id}
            ref={element => { tabRefs.current[item.id] = element; }}
            type="button"
            role="tab"
            id={`tab-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls={`panel-${item.id}`}
            tabIndex={tab === item.id ? 0 : -1}
            className="friends-tab"
            onClick={() => setTab(item.id)}
            onKeyDown={event => onTabKey(event, index)}
          >
            {item.label}
            {item.count !== undefined && item.count > 0 && <span className={item.alert ? "tab-count tab-count-alert" : "tab-count"}>{item.count}</span>}
          </button>
        ))}
      </div>

      <p className={actionError ? "error-state friends-message" : "form-note friends-message"} role={actionError ? "alert" : "status"} aria-live="polite">{actionError || note}</p>

      {tab === "suggestions" && (
        <div role="tabpanel" id="panel-suggestions" aria-labelledby="tab-suggestions">
          <div className="results-heading">
            <h2>People you may know</h2>
            {city && <span>Closest to {city} first</span>}
          </div>
          {me?.latitude == null && (
            <p className="friends-hint">
              <Icon name="pin" size={15} /> For exact distances, <Link href="/profile">pick your city again on your profile</Link>. Until then, people are matched by region and country.
            </p>
          )}
          {suggestions.length === 0 ? (
            <div className="empty-state">
              <span className="empty-icon" aria-hidden="true"><Icon name="music" size={22} /></span>
              <h3>No suggestions right now</h3>
              <p>As more musicians join, the ones closest to you will show up here first.</p>
            </div>
          ) : (
            <div className="person-grid">
              {suggestions.map(profile => {
                const sent = byPerson.get(profile.id);
                return (
                  <PersonTile
                    key={profile.id}
                    profile={profile}
                    details={[nearbyNote(profile, miles), mutualNote(profile.mutual_count)]}
                    onDismiss={sent ? undefined : () => hide(profile)}
                    actions={sent ? (
                      <button type="button" className="button button-outline button-sm" disabled={busy.has(profile.id)} onClick={() => remove(sent, profile.id, `Cancelled your request to ${profile.name}.`)} aria-label={`Cancel your friend request to ${profile.name}`}>Cancel request</button>
                    ) : (
                      <button type="button" className="button button-primary button-sm" onClick={() => setAsking(profile)} aria-label={`Add ${profile.name} as a friend`}><Icon name="user-plus" size={16} /> Add friend</button>
                    )}
                  />
                );
              })}
            </div>
          )}
          {hasMore && (
            <div className="friends-more">
              <button type="button" className="button button-outline button-sm" disabled={loadingMore} onClick={loadMore}>{loadingMore ? "Loading..." : "See more"}</button>
            </div>
          )}
        </div>
      )}

      {asking && <FriendRequestDialog name={handleOf(asking)} onCancel={() => setAsking(null)} onSend={note => add(asking, note)} />}

      {tab === "requests" && (
        <div role="tabpanel" id="panel-requests" aria-labelledby="tab-requests">
          <div className="results-heading">
            <h2>Friend requests</h2>
            {groups.received.length > 0 && <span>{groups.received.length} waiting</span>}
          </div>
          {groups.received.length === 0 ? (
            <div className="empty-state friends-empty">
              <span className="empty-icon" aria-hidden="true"><Icon name="user-plus" size={22} /></span>
              <h3>No new requests</h3>
              <p>When someone adds you, you&apos;ll see it here and on the Friends tab.</p>
            </div>
          ) : (
            <div className="person-grid">
              {groups.received.map(({ friendship, profile }) => (
                <PersonTile
                  key={friendship.id}
                  profile={profile}
                  details={[noteFor(me, profile, miles), mutualNote(mutual.get(profile.id)), ago(friendship.created_at)]}
                  quote={friendship.message ?? undefined}
                  actions={<>
                    <button type="button" className="button button-primary button-sm" disabled={busy.has(friendship.id)} onClick={() => accept(friendship, profile)} aria-label={`Confirm ${profile.name}'s friend request`}>Confirm</button>
                    <button type="button" className="button button-outline button-sm" disabled={busy.has(friendship.id)} onClick={() => remove(friendship, friendship.id, `Deleted ${profile.name}'s request.`)} aria-label={`Delete ${profile.name}'s friend request`}>Delete</button>
                  </>}
                />
              ))}
            </div>
          )}

          {groups.sent.length > 0 && (
            <>
              <div className="results-heading">
                <h2>Sent requests</h2>
                <span>{groups.sent.length} pending</span>
              </div>
              <div className="person-grid">
                {groups.sent.map(({ friendship, profile }) => (
                  <PersonTile
                    key={friendship.id}
                    profile={profile}
                    details={[noteFor(me, profile, miles), `Sent ${ago(friendship.created_at)}${ago(friendship.created_at) === "just now" ? "" : " ago"}`]}
                    quote={friendship.message ?? undefined}
                    actions={<button type="button" className="button button-outline button-sm" disabled={busy.has(friendship.id)} onClick={() => remove(friendship, friendship.id, `Cancelled your request to ${profile.name}.`)} aria-label={`Cancel your friend request to ${profile.name}`}>Cancel request</button>}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {tab === "friends" && (
        <div role="tabpanel" id="panel-friends" aria-labelledby="tab-friends">
          <div className="results-heading">
            <h2>{groups.friends.length} {groups.friends.length === 1 ? "friend" : "friends"}</h2>
          </div>
          {groups.friends.length > 0 && (
            <label className="search-field friends-search">
              <Icon name="search" />
              <span className="visually-hidden">Search your friends</span>
              <input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search your friends" />
            </label>
          )}
          {groups.friends.length === 0 ? (
            <div className="empty-state friends-empty">
              <span className="empty-icon" aria-hidden="true"><Icon name="users" size={22} /></span>
              <h3>No friends yet</h3>
              <p>Add musicians from your suggestions. Once they accept, they&apos;ll show up here.</p>
              <button type="button" className="button button-primary button-sm" onClick={() => setTab("suggestions")}>See suggestions</button>
            </div>
          ) : shownFriends.length === 0 ? (
            <p className="friends-hint">No friends match &ldquo;{search.trim()}&rdquo;.</p>
          ) : (
            <div className="person-grid">
              {shownFriends.map(({ friendship, profile, km }) => (
                <PersonTile
                  key={friendship.id}
                  profile={profile}
                  details={[km != null ? formatDistance(km, miles) : undefined, mutualNote(mutual.get(profile.id))]}
                  actions={<>
                    <Link className="button button-primary button-sm" href={`/messages?with=${profile.id}`} aria-label={`Message ${profile.name}`}><Icon name="message" size={16} /> Message</Link>
                    <button type="button" className="button button-outline button-sm" disabled={busy.has(friendship.id)} aria-label={`Unfriend ${profile.name}`}
                      onClick={() => { if (window.confirm(`Unfriend ${handleOf(profile)}?`)) void remove(friendship, friendship.id, `You unfriended ${handleOf(profile)}.`); }}>
                      Unfriend
                    </button>
                  </>}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function noteFor(me: Profile | null, profile: Profile, miles: boolean) {
  const km = distanceBetween(me, profile);
  return km != null ? formatDistance(km, miles) : undefined;
}
