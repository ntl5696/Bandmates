"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useState, type ComponentProps } from "react";
import Avatar from "./Avatar";
import BrandMark from "./BrandMark";
import Icon, { type IconName } from "./Icon";
import { supabase } from "../lib/supabase";
import { useUser } from "../lib/useUser";
import { handleOf, PROFILE_SAVED_EVENT, profileHref, type ProfileSavedDetail } from "../lib/profiles";
import { FRIENDS_CHANGED_EVENT } from "../lib/friends";
import { dingFor, readyDing } from "../lib/message-ding";
import { MESSAGES_CHANGED_EVENT, unreadConversationsCount, type Message } from "../lib/messages";

const links: { href: string; label: string; icon: IconName }[] = [
  { href: "/", label: "Home", icon: "home" },
  { href: "/feed", label: "Feed", icon: "music" },
  { href: "/discover", label: "Discover", icon: "compass" },
  { href: "/friends", label: "Friends", icon: "users" },
  { href: "/messages", label: "Messages", icon: "message" },
  { href: "/profile", label: "Profile", icon: "user" },
];

type NavLinkProps = ComponentProps<typeof Link> & { "data-tour"?: string; isActive: (pathname: string) => boolean };

/** The link, marked as the current page. Reading the address is the only part that waits for the browser. */
function CurrentLink({ isActive, ...props }: NavLinkProps) {
  const pathname = usePathname();
  return <Link {...props} aria-current={isActive(pathname) ? "page" : undefined} />;
}

/**
 * A menu link that can be prepared ahead of time (Next.js prerendering): it shows straight
 * away, and the current-page highlight is added once the page knows its address.
 */
function NavLink({ isActive, ...props }: NavLinkProps) {
  return (
    <Suspense fallback={<Link {...props} />}>
      <CurrentLink isActive={isActive} {...props} />
    </Suspense>
  );
}

export default function SiteHeader() {
  const user = useUser();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const [me, setMe] = useState<ProfileSavedDetail | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [requests, setRequests] = useState(0);
  const [unread, setUnread] = useState(0);

  // Friend requests waiting for you, shown as a badge on Friends, like the red dot on social apps.
  useEffect(() => {
    if (!user) return;
    let stale = false;
    const count = () => {
      supabase.from("friendships").select("id", { count: "exact", head: true })
        .eq("addressee_id", user.id).eq("status", "pending")
        .then(({ count: waiting, error }) => { if (!stale) setRequests(error ? 0 : waiting ?? 0); });
    };
    count();
    const onVisible = () => { if (document.visibilityState === "visible") count(); };
    window.addEventListener(FRIENDS_CHANGED_EVENT, count);
    document.addEventListener("visibilitychange", onVisible);
    return () => { stale = true; window.removeEventListener(FRIENDS_CHANGED_EVENT, count); document.removeEventListener("visibilitychange", onVisible); };
  }, [user]);

  // Chats with unread messages, kept live as messages arrive, with a ding for new ones.
  useEffect(() => {
    if (!user) return;
    let stale = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const count = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        unreadConversationsCount().then(total => { if (!stale) setUnread(total); }).catch(() => { if (!stale) setUnread(0); });
      }, 250);
    };
    count();
    const channel = supabase.channel(`unread:${user.id}:${crypto.randomUUID()}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, payload => {
        count();
        void dingFor(payload.new as Message, user.id);
      })
      .subscribe();
    const stopDing = readyDing();
    const onVisible = () => { if (document.visibilityState === "visible") count(); };
    window.addEventListener(MESSAGES_CHANGED_EVENT, count);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stale = true;
      clearTimeout(timer);
      stopDing();
      void supabase.removeChannel(channel);
      window.removeEventListener(MESSAGES_CHANGED_EVENT, count);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [user]);

  // Your name and picture for the header avatar.
  useEffect(() => {
    if (!user) return;
    let stale = false;
    supabase.from("profiles").select("*").eq("id", user.id).maybeSingle().then(({ data, error }) => {
      if (stale) return;
      if (error) console.error("Could not load your profile for the header:", error.message);
      setMe(data ? { name: handleOf(data), avatar_url: data.avatar_url ?? null, username: data.username } : null);
    });
    supabase.from("admins").select("user_id").eq("user_id", user.id).maybeSingle().then(({ data }) => {
      if (!stale) setIsAdmin(Boolean(data));
    });
    const onSaved = (event: Event) => setMe((event as CustomEvent<ProfileSavedDetail>).detail);
    window.addEventListener(PROFILE_SAVED_EVENT, onSaved);
    return () => { stale = true; window.removeEventListener(PROFILE_SAVED_EVENT, onSaved); };
  }, [user]);

  async function signOut() {
    setSigningOut(true);
    setSignOutError("");
    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        setSignOutError(error.message);
        console.error("Could not sign out:", error.message);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not sign out. Please try again.";
      setSignOutError(message);
      console.error("Could not sign out:", message);
    } finally {
      setSigningOut(false);
    }
  }

  const badges: Record<string, number> = user ? { "/friends": requests, "/messages": unread } : {};
  const badgeLabel = (href: string, count: number) => (href === "/friends"
    ? `${count} new ${count === 1 ? "request" : "requests"}`
    : `${count} unread ${count === 1 ? "chat" : "chats"}`);

  // Like Instagram, Profile opens your own profile (posts, friends, Edit profile).
  // Until you've made one, it opens the page where you make it.
  const ownProfile = user && me ? profileHref({ id: user.id, username: me.username }) : "/profile";
  const hrefFor = (href: string) => (href === "/profile" ? ownProfile : href);

  const activeFor = (href: string) => (pathname: string) => {
    if (href === "/") return pathname === "/";
    if (href === "/profile") return pathname.startsWith("/profile") || pathname === ownProfile || Boolean(user && pathname === `/musicians/${user.id}`);
    return pathname.startsWith(href);
  };

  return (
    <header className="site-header">
      <div className="nav-inner">
        <Link className="brand" href="/" aria-label="Bandmates home"><BrandMark />bandmates<span className="brand-period">.</span></Link>
        <nav className="main-nav" aria-label="Main navigation">
          {links.map(link => (
            <NavLink key={link.href} data-tour={link.href} className="nav-link" href={hrefFor(link.href)} isActive={activeFor(link.href)}>
              <span className="nav-icon">
                <Icon name={link.icon} size={20} />
                {badges[link.href] > 0 && <span className="nav-badge" aria-hidden="true">{badges[link.href] > 9 ? "9+" : badges[link.href]}</span>}
              </span>
              <span>{link.label}</span>
              {badges[link.href] > 0 && <span className="visually-hidden">, {badgeLabel(link.href, badges[link.href])}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="nav-account">
          <NavLink data-tour="/settings" className="icon-button" href="/settings" aria-label="Settings" title="Settings" isActive={activeFor("/settings")}><Icon name="settings" size={18} /></NavLink>
          {user ? (
            <>
              {isAdmin && <Link className="icon-button" href="/admin" aria-label="Review reports" title="Review reports"><Icon name="shield" size={18} /></Link>}
              <Link className="nav-avatar" href={ownProfile} aria-label="Your profile">
                <Avatar name={me?.name || user.email || "?"} seed={user.id} src={me?.avatar_url} size="sm" />
              </Link>
              <button className="icon-button nav-signout" onClick={signOut} disabled={signingOut} aria-label={signingOut ? "Signing out" : "Sign out"} title="Sign out">
                <Icon name="logout" size={18} />
              </button>
            </>
          ) : user === null ? (
            <>
              <Link className="button button-ghost button-sm nav-login" href="/login">Log in</Link>
              <Link className="button button-primary button-sm" href="/login">Join</Link>
            </>
          ) : null}
        </div>
        {signOutError && <span className="nav-error" role="alert">{signOutError}</span>}
      </div>
    </header>
  );
}
