"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import Icon from "../Icon";
import BlockedMembers from "./BlockedMembers";
import FriendRequestSetting from "./FriendRequestSetting";
import { forgetProfile } from "../../lib/profile-cache";
import { POSTS_CHANGED_EVENT } from "../../lib/posts";
import { supabase } from "../../lib/supabase";

type Privacy = {
  private_account: boolean;
  show_name: boolean;
  show_on_map: boolean;
  show_in_suggestions: boolean;
};
type Loaded = Privacy & { fullName: string; hasCity: boolean };
type Status = "loading" | "ready" | "no-profile" | { error: string };

const NOT_SET_UP = "Privacy settings aren't set up in the database yet. Run supabase/account.sql (and supabase/map.sql) in the Supabase SQL Editor.";
const notSetUp = (message: string) => /private_account|show_name|show_in_suggestions|show_on_map|profile_private/.test(message);

/**
 * Who can see what, like Instagram's "Account privacy". Each switch saves straight away.
 * With `inSetup` it's only the switches a new member hasn't been asked about yet, without the panel.
 */
export default function PrivacySettings({ user, inSetup = false }: { user: User; inSetup?: boolean }) {
  const [settings, setSettings] = useState<Loaded | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [saving, setSaving] = useState<keyof Privacy | null>(null);
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);

  useEffect(() => {
    let stale = false;
    Promise.all([
      supabase.from("profiles").select("private_account, show_name, show_on_map, show_in_suggestions, latitude").eq("id", user.id).maybeSingle(),
      supabase.from("profile_private").select("full_name").eq("id", user.id).maybeSingle(),
    ]).then(([profile, hidden]) => {
      if (stale) return;
      const error = profile.error ?? hidden.error;
      if (error) { setStatus({ error: notSetUp(error.message) ? NOT_SET_UP : error.message }); return; }
      if (!profile.data) { setStatus("no-profile"); return; }
      setSettings({
        private_account: profile.data.private_account,
        show_name: profile.data.show_name,
        show_on_map: profile.data.show_on_map,
        show_in_suggestions: profile.data.show_in_suggestions,
        fullName: hidden.data?.full_name ?? "",
        hasCity: profile.data.latitude != null,
      });
      setStatus("ready");
    });
    return () => { stale = true; };
  }, [user.id]);

  async function change(key: keyof Privacy, value: boolean) {
    if (!settings) return;
    const before = settings;
    setSettings({ ...settings, [key]: value });
    setSaving(key);
    setNote(null);
    // Hiding your name takes it off your public profile; showing it puts it back.
    const update = key === "show_name" ? { show_name: value, name: value ? settings.fullName : "" } : { [key]: value };
    const { error } = await supabase.from("profiles").update(update).eq("id", user.id);
    setSaving(null);
    if (error) {
      setSettings(before);
      setNote({ text: notSetUp(error.message) ? NOT_SET_UP : `Couldn't save that: ${error.message}`, error: true });
      return;
    }
    forgetProfile(user.id);
    if (key === "private_account") window.dispatchEvent(new CustomEvent(POSTS_CHANGED_EVENT));
    setNote({ text: "Saved." });
  }

  const toggle = (key: keyof Privacy, title: string, detail: React.ReactNode) => (
    <label className="settings-toggle">
      <input type="checkbox" checked={settings?.[key] ?? false} disabled={saving === key} onChange={event => void change(key, event.target.checked)} />
      <span><strong>{title}</strong><small>{detail}</small></span>
    </label>
  );

  const content = (
    <>
      {status === "loading" && <p className="settings-status" role="status">Loading your privacy settings...</p>}
      {status === "no-profile" && <p className="settings-help">Create your profile first, then come back to choose who sees what. <Link href="/profile">Create your profile</Link></p>}
      {typeof status === "object" && <p className="settings-error" role="alert">{status.error}</p>}

      {status === "ready" && settings && (
        <div className="settings-group settings-last">
          {toggle("private_account", "Private account", settings.private_account
            ? "Only your friends can see your posts, likes and comments. Others see your profile and a lock on your posts."
            : "Anyone on Bandmates can see your posts. Turn this on so only friends can.")}
          {!inSetup && toggle("show_name", "Show my name", settings.fullName
            ? settings.show_name ? `People see "${settings.fullName}" under your username.` : "Only your username shows. Your name stays private, even from other members."
            : <>You haven&apos;t added a name. <Link href="/profile">Add one on your profile</Link>.</>)}
          {!inSetup && toggle("show_on_map", "Show my city on the map", settings.hasCity || !settings.show_on_map
            ? "Puts a pin on your city in Discover. Only your city shows, never your address."
            : <>Pick your city from the list on <Link href="/profile">your profile</Link> so we can place it.</>)}
          {toggle("show_in_suggestions", "Suggest me to musicians nearby", "Show your profile in other people's friend suggestions. You can still be found in Discover.")}
          <p className={note?.error ? "settings-error" : "settings-status settings-done"} role={note?.error ? "alert" : "status"} aria-live="polite">{note?.text}</p>
        </div>
      )}
    </>
  );
  if (inSetup) return content;

  return (
    <section className="settings-panel settings-section" id="privacy" aria-labelledby="privacy-heading">
      <div className="settings-section-heading">
        <span className="settings-section-icon" aria-hidden="true"><Icon name="lock" size={20} /></span>
        <div><h2 id="privacy-heading">Privacy</h2><p>Choose who sees your posts and details.</p></div>
      </div>

      {content}
      {status === "ready" && <FriendRequestSetting userId={user.id} />}
      <BlockedMembers />
    </section>
  );
}
