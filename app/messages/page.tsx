"use client";

import { handleOf } from "../../lib/profiles";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Icon from "../Icon";
import ChatThread from "./ChatThread";
import PeoplePicker from "./PeoplePicker";
import { ChatAvatar, chatPreview, chatTitle, type MiniProfile, type ProfileMap } from "./shared";
import { supabase } from "../../lib/supabase";
import { useUser } from "../../lib/useUser";
import { isMuted, loadMutes, type ChatMutes } from "../../lib/chat-mutes";
import { myFriendships, otherPerson, type Friendship } from "../../lib/friends";
import { createGroupChat, listConversations, messagesErrorMessage, shortTime, startDirectChat, type ConversationSummary } from "../../lib/messages";

type Status = "loading" | "ready" | { error: string };

export default function MessagesPage() {
  const user = useUser();
  const [status, setStatus] = useState<Status>("loading");
  const [chats, setChats] = useState<ConversationSummary[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<ProfileMap>(new Map());
  const [friends, setFriends] = useState<MiniProfile[]>([]);
  const [mutes, setMutes] = useState<ChatMutes>(new Map());
  const [search, setSearch] = useState("");
  const [composing, setComposing] = useState(false);
  const [notice, setNotice] = useState("");
  const known = useRef<Set<string>>(new Set());
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Names and pictures for everyone in your chats, fetched once each.
  const ensureProfiles = useCallback(async (ids: (string | null)[]) => {
    const missing = [...new Set(ids)].filter((id): id is string => Boolean(id) && !known.current.has(id as string));
    if (!missing.length) return;
    for (const id of missing) known.current.add(id);
    const { data } = await supabase.from("profiles").select("id, username, name, show_name, avatar_url, area").in("id", missing);
    if (data?.length) setProfiles(current => { const next = new Map(current); for (const person of data) next.set(person.id, person); return next; });
  }, []);

  const refreshInbox = useCallback(async () => {
    const [list, muted] = await Promise.all([
      listConversations(),
      // Chats still work if this fails, for example before chat-mutes.sql is run.
      loadMutes().catch(error => { console.error("Could not load muted chats:", error); return null; }),
    ]);
    if (muted) setMutes(muted);
    setChats(list);
    await ensureProfiles(list.flatMap(chat => [...chat.member_ids, chat.last_sender_id]));
  }, [ensureProfiles]);

  // Several messages can arrive at once; refresh the inbox once for all of them.
  const scheduleRefresh = useCallback(() => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => { refreshInbox().catch(() => {}); }, 300);
  }, [refreshInbox]);

  const select = useCallback((id: string | null) => {
    setSelected(id);
    // Keep the open chat in the address bar, so it survives a refresh and can be bookmarked.
    window.history.replaceState(null, "", id ? `/messages?c=${id}` : "/messages");
  }, []);

  useEffect(() => {
    if (!user) return;
    let stale = false;
    (async () => {
      const [, links] = await Promise.all([refreshInbox(), myFriendships(user.id)]);
      if (stale) return;
      if (links.error) throw new Error(messagesErrorMessage(links.error));
      const friendIds = (links.data as Friendship[]).filter(row => row.status === "accepted").map(row => otherPerson(row, user.id));
      if (friendIds.length) {
        const { data } = await supabase.from("profiles").select("id, username, name, show_name, avatar_url, area").in("id", friendIds);
        if (stale) return;
        setFriends(data ?? []);
      } else {
        // Coming back after unfriending or blocking the last one.
        setFriends([]);
      }
      setStatus("ready");

      // /messages?with=<id> opens (or starts) your chat with that friend; ?c=<id> opens a chat.
      const params = new URLSearchParams(window.location.search);
      const withId = params.get("with");
      if (withId) {
        try {
          const id = await startDirectChat(withId);
          if (!stale) { await ensureProfiles([withId]); select(id); }
        } catch (error) {
          if (!stale) { setNotice(error instanceof Error ? error.message : "Couldn't open that chat."); select(null); }
        }
      } else if (params.get("c")) {
        setSelected(params.get("c"));
      }
    })().catch(error => { if (!stale) setStatus({ error: error instanceof Error ? error.message : "Couldn't load your messages." }); });
    return () => { stale = true; };
  }, [user, refreshInbox, ensureProfiles, select]);

  // Any new message you can see (in any chat) moves that chat to the top of the inbox.
  useEffect(() => {
    if (!user) return;
    const channel = supabase.channel(`inbox:${user.id}:${crypto.randomUUID()}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, scheduleRefresh)
      // Removed from a group: take it out of the inbox.
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "conversation_members" }, payload => {
        if ((payload.old as { user_id?: string }).user_id === user.id) scheduleRefresh();
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); if (refreshTimer.current) clearTimeout(refreshTimer.current); };
  }, [user, scheduleRefresh]);

  const onRead = useCallback((id: string) => {
    setChats(current => current.map(chat => (chat.id === id ? { ...chat, unread_count: 0 } : chat)));
  }, []);

  const onMuteChange = useCallback((id: string, until: string | null | undefined) => {
    setMutes(current => { const next = new Map(current); if (until === undefined) next.delete(id); else next.set(id, until); return next; });
  }, []);

  const friendIds = useMemo(() => new Set(friends.map(friend => friend.id)), [friends]);

  const shown = useMemo(() => {
    const wanted = search.trim().toLowerCase();
    if (!wanted) return chats;
    return chats.filter(chat => {
      const names = chat.member_ids.map(id => { const person = profiles.get(id); return person ? `${handleOf(person)} ${person.name}` : ""; }).join(" ");
      return `${chat.name ?? ""} ${names}`.toLowerCase().includes(wanted);
    });
  }, [chats, profiles, search]);

  if (user === null) {
    return (
      <section className="gated-state">
        <span className="badge"><Icon name="message" size={14} /> Talk it through</span>
        <h1>Plan your next <span>session.</span></h1>
        <p>Sign in to message your friends and start group chats.</p>
        <Link className="button button-primary" href="/login">Sign in to continue <Icon name="arrow-right" /></Link>
      </section>
    );
  }
  if (user === undefined || status === "loading") return <p className="page-loading" role="status">Loading your messages...</p>;
  if (typeof status === "object") return <p className="error-state" role="alert">Couldn&apos;t load your messages: {status.error}</p>;

  async function startChat(ids: string[], groupName: string) {
    const id = ids.length === 1 ? await startDirectChat(ids[0]) : await createGroupChat(groupName, ids);
    setComposing(false);
    await refreshInbox();
    select(id);
  }

  return (
    <section className={`messages-page${selected ? " has-chat" : ""}`}>
      <aside className="inbox" aria-label="Chats">
        <div className="inbox-head">
          <h1>Messages</h1>
          <button type="button" className="icon-button icon-button-outline" onClick={() => setComposing(true)} aria-label="New message or group" title="New message"><Icon name="edit" size={18} /></button>
        </div>
        <label className="search-field inbox-search">
          <Icon name="search" />
          <span className="visually-hidden">Search chats</span>
          <input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search chats" />
        </label>
        {notice && <p className="field-error inbox-notice" role="alert">{notice}</p>}
        {chats.length === 0 ? (
          <div className="inbox-empty">
            <span className="empty-icon" aria-hidden="true"><Icon name="message" size={22} /></span>
            <h2>No messages yet</h2>
            <p>{friends.length ? "Start a chat with a friend, or make a group for your band." : "Add some friends first. You can message anyone you're friends with."}</p>
            {friends.length
              ? <button type="button" className="button button-primary button-sm" onClick={() => setComposing(true)}><Icon name="edit" size={16} /> New message</button>
              : <Link className="button button-primary button-sm" href="/friends"><Icon name="users" size={16} /> Find friends</Link>}
          </div>
        ) : shown.length === 0 ? (
          <p className="inbox-none">No chats match &ldquo;{search.trim()}&rdquo;.</p>
        ) : (
          <ul className="inbox-list">
            {shown.map(chat => {
              const title = chatTitle(chat.kind, chat.name, chat.member_ids, profiles);
              const unread = chat.unread_count > 0;
              return (
                <li key={chat.id}>
                  <button type="button" className={`inbox-item${unread ? " is-unread" : ""}`} aria-current={chat.id === selected ? "true" : undefined} onClick={() => select(chat.id)}>
                    <ChatAvatar kind={chat.kind} memberIds={chat.member_ids} profiles={profiles} />
                    <span className="inbox-text">
                      <span className="inbox-title"><strong>{title}</strong><time dateTime={chat.last_message_at}>{shortTime(chat.last_message_at)}</time></span>
                      <span className="inbox-preview">{chatPreview(chat, user.id, profiles)}</span>
                    </span>
                    {isMuted(mutes.get(chat.id)) && <span className="inbox-muted"><Icon name="bell-off" size={15} /><span className="visually-hidden">Muted</span></span>}
                    {unread && <span className="inbox-dot"><span className="visually-hidden">{chat.unread_count} unread</span></span>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </aside>

      <div className="chat-pane">
        {selected ? (
          <ChatThread
            key={selected}
            conversationId={selected}
            me={user.id}
            profiles={profiles}
            ensureProfiles={ensureProfiles}
            friends={friends}
            friendIds={friendIds}
            mutedUntil={mutes.get(selected)}
            onMuteChange={onMuteChange}
            onBack={() => select(null)}
            onRead={onRead}
            onChanged={scheduleRefresh}
            onLeft={() => { select(null); scheduleRefresh(); }}
          />
        ) : (
          <div className="chat-placeholder">
            <span className="empty-icon" aria-hidden="true"><Icon name="message" size={22} /></span>
            <h2>Your messages</h2>
            <p>Pick a chat, or start a new one with your friends.</p>
            <button type="button" className="button button-primary button-sm" onClick={() => setComposing(true)}><Icon name="edit" size={16} /> New message</button>
          </div>
        )}
      </div>

      {composing && <PeoplePicker mode="new" friends={friends} onCancel={() => setComposing(false)} onDone={startChat} />}
    </section>
  );
}
