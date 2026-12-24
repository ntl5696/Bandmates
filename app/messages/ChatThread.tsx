"use client";

import { handleOf, profileHref } from "../../lib/profiles";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Avatar from "../Avatar";
import CallButtons from "../calls/CallButtons";
import Icon from "../Icon";
import GroupInfo from "./GroupInfo";
import MuteMenu from "./MuteMenu";
import { ChatAvatar, chatTitle, firstName, type MiniProfile, type ProfileMap } from "./shared";
import { supabase } from "../../lib/supabase";
import { messageWarning } from "../../lib/links";
import { blockedLanguageMessage, containsBlockedLanguage } from "../../lib/moderation";
import {
  dayLabel, loadConversation, loadMessages, markRead, MESSAGE_LIMIT, sendMessage, unsendMessage, type Member, type Message,
} from "../../lib/messages";

type ChatThreadProps = {
  conversationId: string;
  me: string;
  profiles: ProfileMap;
  ensureProfiles: (ids: (string | null)[]) => Promise<void>;
  friends: MiniProfile[];
  friendIds: Set<string>;
  mutedUntil: string | null | undefined;
  onMuteChange: (conversationId: string, until: string | null | undefined) => void;
  onBack: () => void;
  onRead: (conversationId: string) => void;
  onChanged: () => void;
  onLeft: () => void;
};

type Meta = { kind: "direct" | "group"; name: string | null };
type Status = "loading" | "ready" | "missing" | "removed" | { error: string };

// Messages from the same person this close together are drawn as one block.
const GROUP_GAP_MS = 5 * 60 * 1000;
// Times come back in slightly different formats (saved, live, or just sent), so compare them as dates.
const at = (iso: string) => Date.parse(iso);
const byTime = (a: Message, b: Message) => at(a.created_at) - at(b.created_at);
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

export default function ChatThread({ conversationId, me, profiles, ensureProfiles, friends, friendIds, mutedUntil, onMuteChange, onBack, onRead, onChanged, onLeft }: ChatThreadProps) {
  const [status, setStatus] = useState<Status>("loading");
  const [meta, setMeta] = useState<Meta | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [draft, setDraft] = useState("");
  const [sendError, setSendError] = useState("");
  const [showInfo, setShowInfo] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const stickToBottom = useRef(true);
  const restoreScroll = useRef<{ height: number; top: number } | null>(null);

  const read = useCallback(() => {
    if (document.visibilityState !== "visible") return;
    markRead(conversationId).then(() => onRead(conversationId)).catch(() => {});
  }, [conversationId, onRead]);

  const reloadDetails = useCallback(async () => {
    const { conversation, members: people } = await loadConversation(conversationId);
    if (!conversation) return setStatus("missing");
    setMeta({ kind: conversation.kind, name: conversation.name });
    setMembers(people);
    void ensureProfiles(people.map(member => member.user_id));
  }, [conversationId, ensureProfiles]);

  // Load the chat. The page gives each chat its own ChatThread (keyed by id), so state starts fresh.
  useEffect(() => {
    let stale = false;
    (async () => {
      const [{ conversation, members: people }, page] = await Promise.all([loadConversation(conversationId), loadMessages(conversationId)]);
      if (stale) return;
      if (!conversation) return setStatus("missing");
      setMeta({ kind: conversation.kind, name: conversation.name });
      setMembers(people);
      setMessages(page.messages);
      setHasMore(page.hasMore);
      await ensureProfiles([...people.map(member => member.user_id), ...page.messages.map(message => message.sender_id)]);
      if (stale) return;
      setStatus("ready");
      read();
    })().catch(error => { if (!stale) setStatus({ error: error instanceof Error ? error.message : "Couldn't load this chat." }); });
    return () => { stale = true; };
  }, [conversationId, ensureProfiles, read]);

  // Live updates: new and unsent messages, people joining or leaving, and read receipts.
  useEffect(() => {
    // A unique channel name, so a quick remount never picks up one that is still closing.
    const channel = supabase.channel(`chat:${conversationId}:${crypto.randomUUID()}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `conversation_id=eq.${conversationId}` }, payload => {
        const message = payload.new as Message;
        setMessages(current => (current.some(item => item.id === message.id) ? current : [...current, message].sort(byTime)));
        void ensureProfiles([message.sender_id]);
        if (message.sender_id !== me) read();
        if (message.kind === "system") void reloadDetails();
      })
      // Deletes can't be filtered by chat, but only carry the message id.
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "messages" }, payload => {
        const id = (payload.old as { id?: string }).id;
        if (id) setMessages(current => current.filter(item => item.id !== id));
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "conversation_members", filter: `conversation_id=eq.${conversationId}` }, payload => {
        const updated = payload.new as Member;
        setMembers(current => current.map(member => (member.user_id === updated.user_id ? updated : member)));
      })
      // Someone left or was removed. Deletes can't be filtered, but carry the chat and person.
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "conversation_members" }, payload => {
        const gone = payload.old as { conversation_id?: string; user_id?: string };
        if (gone.conversation_id !== conversationId) return;
        if (gone.user_id === me) setStatus("removed");
        else void reloadDetails();
      })
      .subscribe();
    const onVisible = () => read();
    document.addEventListener("visibilitychange", onVisible);
    return () => { void supabase.removeChannel(channel); document.removeEventListener("visibilitychange", onVisible); };
  }, [conversationId, me, ensureProfiles, read, reloadDetails]);

  // Stay at the newest message, unless you've scrolled up to read older ones.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    if (restoreScroll.current) {
      list.scrollTop = list.scrollHeight - restoreScroll.current.height + restoreScroll.current.top;
      restoreScroll.current = null;
    } else if (stickToBottom.current) {
      list.scrollTop = list.scrollHeight;
    }
  }, [messages, status]);

  function onScroll() {
    const list = listRef.current;
    if (list) stickToBottom.current = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
  }

  async function loadOlder() {
    const list = listRef.current;
    if (!messages.length || !list) return;
    setLoadingOlder(true);
    try {
      const page = await loadMessages(conversationId, messages[0].created_at);
      restoreScroll.current = { height: list.scrollHeight, top: list.scrollTop };
      setMessages(current => [...page.messages.filter(item => !current.some(shown => shown.id === item.id)), ...current]);
      setHasMore(page.hasMore);
      void ensureProfiles(page.messages.map(message => message.sender_id));
    } catch (error) {
      setSendError(error instanceof Error ? error.message : "Couldn't load older messages.");
    } finally {
      setLoadingOlder(false);
    }
  }

  const flagged = containsBlockedLanguage(draft);

  async function send() {
    const text = draft.trim();
    if (!text || flagged) return;
    // Show it right away; swap in the saved copy when it comes back.
    const temp: Message = { id: `temp-${crypto.randomUUID()}`, conversation_id: conversationId, sender_id: me, kind: "text", body: text, created_at: new Date().toISOString() };
    stickToBottom.current = true;
    setMessages(current => [...current, temp]);
    setPending(current => new Set(current).add(temp.id));
    setDraft("");
    setSendError("");
    if (inputRef.current) inputRef.current.style.height = "";
    try {
      const saved = await sendMessage(conversationId, me, text);
      setMessages(current => {
        const without = current.filter(item => item.id !== temp.id);
        return without.some(item => item.id === saved.id) ? without : [...without, saved].sort(byTime);
      });
      onChanged();
    } catch (error) {
      setMessages(current => current.filter(item => item.id !== temp.id));
      setDraft(current => current || text);
      setSendError(error instanceof Error ? error.message : "Couldn't send your message.");
    } finally {
      setPending(current => { const next = new Set(current); next.delete(temp.id); return next; });
    }
  }

  async function unsend(message: Message) {
    if (!window.confirm("Unsend this message? It will be removed for everyone.")) return;
    try {
      await unsendMessage(message.id);
      setMessages(current => current.filter(item => item.id !== message.id));
      onChanged();
    } catch (error) {
      setSendError(error instanceof Error ? error.message : "Couldn't unsend that message.");
    }
  }

  const others = members.filter(member => member.user_id !== me);
  const otherIds = others.map(member => member.user_id);
  const isGroup = meta?.kind === "group";
  const title = meta ? chatTitle(meta.kind, meta.name, otherIds, profiles) : "";
  const direct = !isGroup ? profiles.get(otherIds[0]) : undefined;
  const canSend = isGroup || otherIds.some(id => friendIds.has(id));
  const nameOf = (id: string | null) => (id === me ? "You" : id ? handleOf(profiles.get(id), "Someone") : "Someone");

  // "Seen" under your latest message: by the other person, or by name in a group.
  const lastMine = [...messages].reverse().find(message => message.sender_id === me && message.kind === "text" && !pending.has(message.id));
  const seenBy = lastMine ? others.filter(member => at(member.last_read_at) >= at(lastMine.created_at)).map(member => firstName(nameOf(member.user_id))) : [];
  const seenText = !seenBy.length ? "" : !isGroup ? "Seen" : seenBy.length === others.length && others.length > 1 ? "Seen by everyone" : `Seen by ${seenBy.join(", ")}`;

  const header = (
    <header className="chat-header">
      <button type="button" className="icon-button chat-back" onClick={onBack} aria-label="Back to all chats" title="Back"><Icon name="arrow-left" /></button>
      {meta && <ChatAvatar kind={meta.kind} memberIds={otherIds} profiles={profiles} />}
      <div className="chat-header-text">
        <h2>{direct ? <Link href={profileHref(direct)}>{title}</Link> : title || "Chat"}</h2>
        {meta && <p>{isGroup ? `${members.length} members` : direct?.area}</p>}
      </div>
      <div className="chat-actions">
      {meta && status === "ready" && canSend && <CallButtons conversationId={conversationId} isGroup={isGroup} />}
      {meta && status === "ready" && <MuteMenu conversationId={conversationId} me={me} mutedUntil={mutedUntil} onChange={onMuteChange} />}
      {isGroup && <button type="button" className="icon-button" onClick={() => setShowInfo(true)} aria-label="Group details" title="Group details"><Icon name="info" /></button>}
      </div>
    </header>
  );

  if (status === "loading") return <section className="chat-thread">{header}<p className="chat-status" role="status">Loading messages...</p></section>;
  if (status === "missing") return <section className="chat-thread">{header}<p className="chat-status">This chat isn&apos;t available. You may have left it or been removed.</p></section>;
  if (status === "removed") return <section className="chat-thread">{header}<p className="chat-status">You&apos;re no longer in this group, so you won&apos;t see new messages.</p></section>;
  if (typeof status === "object") return <section className="chat-thread">{header}<p className="chat-status error-state" role="alert">{status.error}</p></section>;

  return (
    <section className="chat-thread" aria-label={`Chat with ${title}`}>
      {header}
      <div className="chat-scroll" ref={listRef} onScroll={onScroll}>
        {hasMore && (
          <div className="chat-older">
            <button type="button" className="button button-ghost button-sm" disabled={loadingOlder} onClick={loadOlder}>{loadingOlder ? "Loading..." : "Load earlier messages"}</button>
          </div>
        )}
        {messages.length === 0 && (
          <div className="chat-intro">
            {meta && <ChatAvatar kind={meta.kind} memberIds={otherIds} profiles={profiles} />}
            <h3>{title}</h3>
            <p>{isGroup ? "Say hello to the group." : `You and ${firstName(title)} are friends on Bandmates. Say hi!`}</p>
          </div>
        )}
        <ol className="chat-messages" role="log" aria-label="Messages">
          {messages.map((message, index) => {
            const previous = messages[index - 1];
            const next = messages[index + 1];
            const newDay = !previous || new Date(previous.created_at).toDateString() !== new Date(message.created_at).toDateString();
            const divider = newDay && <li className="chat-day" key={`day-${message.id}`}><span>{dayLabel(message.created_at)}</span></li>;

            if (message.kind === "system") {
              return [divider, <li key={message.id} className="chat-system">{nameOf(message.sender_id)} {message.body}</li>];
            }

            const joins = (a?: Message, b?: Message) => Boolean(a && b && a.kind === "text" && b.kind === "text" && a.sender_id === b.sender_id
              && at(b.created_at) - at(a.created_at) < GROUP_GAP_MS
              && new Date(a.created_at).toDateString() === new Date(b.created_at).toDateString());
            const first = !joins(previous, message);
            const last = !joins(message, next);
            const mine = message.sender_id === me;
            const sender = message.sender_id ? profiles.get(message.sender_id) : undefined;
            const warning = mine ? null : messageWarning(message.body);

            return [divider, (
              <li key={message.id} className={`chat-row${mine ? " is-mine" : ""}${first ? " is-first" : ""}${last ? " is-last" : ""}`}>
                {!mine && (
                  <span className="chat-row-avatar">{last && <Avatar name={handleOf(sender, "?")} seed={message.sender_id ?? "gone"} src={sender?.avatar_url} size="sm" />}</span>
                )}
                <div className="chat-bubble-wrap">
                  {!mine && isGroup && first && <span className="chat-sender">{sender?.name ?? "Someone"}</span>}
                  <div className="chat-bubble-line">
                    <p className={`chat-bubble${pending.has(message.id) ? " is-pending" : ""}`} title={new Date(message.created_at).toLocaleString()}>
                      <span className="visually-hidden">{nameOf(message.sender_id)}, {timeOf(message.created_at)}: </span>
                      {message.body}
                    </p>
                    {mine && !pending.has(message.id) && (
                      <button type="button" className="icon-button chat-unsend" onClick={() => unsend(message)} aria-label="Unsend message" title="Unsend"><Icon name="trash" size={14} /></button>
                    )}
                  </div>
                  {warning && <p className="chat-warning"><Icon name="shield" size={14} /> {warning}</p>}
                  {last && <span className="chat-time">{pending.has(message.id) ? "Sending..." : timeOf(message.created_at)}</span>}
                </div>
              </li>
            )];
          })}
        </ol>
        {seenText && <p className="chat-seen">{seenText}</p>}
      </div>

      {canSend ? (
        <form className="chat-composer" onSubmit={event => { event.preventDefault(); void send(); }}>
          {(flagged || sendError) && <p className="field-error chat-composer-error" role="alert">{flagged ? blockedLanguageMessage : sendError}</p>}
          <label className="visually-hidden" htmlFor="chat-input">Message</label>
          <textarea
            id="chat-input"
            ref={inputRef}
            rows={1}
            maxLength={MESSAGE_LIMIT}
            value={draft}
            aria-invalid={flagged || undefined}
            placeholder={isGroup ? "Message the group" : `Message ${firstName(title)}`}
            onChange={event => {
              setDraft(event.target.value);
              // Grow with the text, up to about five lines.
              event.target.style.height = "";
              event.target.style.height = `${Math.min(event.target.scrollHeight, 132)}px`;
            }}
            onKeyDown={event => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void send();
              }
            }}
          />
          <button className="icon-button chat-send" disabled={!draft.trim() || flagged} aria-label="Send" title="Send (Enter)"><Icon name="send" size={18} /></button>
          {draft.length > MESSAGE_LIMIT - 200 && <span className="chat-count">{draft.length}/{MESSAGE_LIMIT}</span>}
        </form>
      ) : (
        <p className="chat-locked">
          You&apos;re not friends with {title} anymore, so you can&apos;t reply. {direct && <Link href={profileHref(direct)}>Add them as a friend</Link>} to message again.
        </p>
      )}

      {showInfo && meta && (
        <GroupInfo
          conversationId={conversationId}
          name={meta.name}
          me={me}
          members={members}
          profiles={profiles}
          friends={friends}
          onClose={() => setShowInfo(false)}
          onChanged={() => { void reloadDetails(); onChanged(); }}
          onLeft={() => { setShowInfo(false); onLeft(); }}
        />
      )}
    </section>
  );
}
