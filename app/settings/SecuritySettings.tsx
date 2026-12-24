"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { User, UserIdentity } from "@supabase/supabase-js";
import Icon from "../Icon";
import { deviceName, endSession, eventLabel, mySessions, securityEvents, SESSIONS_CHANGED_EVENT, whenText, type LoginSession, type SecurityEvent } from "../../lib/security";
import { PASSKEYS_ON } from "../../lib/passkeys";
import { supabase } from "../../lib/supabase";
import Passkeys from "./Passkeys";
import TwoStepLogin from "./TwoStepLogin";

const messageOf = (problem: unknown) => (problem instanceof Error ? problem.message : "Something went wrong. Please try again.");

/** Keeping other people out of your account, like Instagram's "Password and security". */
export default function SecuritySettings({ user }: { user: User }) {
  return (
    <section className="settings-panel settings-section" id="security" aria-labelledby="security-heading">
      <div className="settings-section-heading">
        <span className="settings-section-icon" aria-hidden="true"><Icon name="shield" size={20} /></span>
        <div><h2 id="security-heading">Security</h2><p>Keep other people out of your account.</p></div>
      </div>
      <TwoStepLogin user={user} />
      {PASSKEYS_ON && <Passkeys />}
      <Devices />
      <ConnectedAccounts />
      <Activity />
    </section>
  );
}

function Devices() {
  const router = useRouter();
  const [sessions, setSessions] = useState<LoginSession[] | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let stale = false;
    const load = () => { mySessions().then(list => { if (!stale) setSessions(list); }, problem => { if (!stale) setError(messageOf(problem)); }); };
    load();
    window.addEventListener(SESSIONS_CHANGED_EVENT, load);
    return () => { stale = true; window.removeEventListener(SESSIONS_CHANGED_EVENT, load); };
  }, []);

  async function logOut(session: LoginSession) {
    setBusy(session.id);
    setError("");
    try { await endSession(session.id); } catch (problem) { setError(messageOf(problem)); }
    setBusy("");
  }

  async function logOutAll() {
    if (!window.confirm("Log out of Bandmates on every device, including this one?")) return;
    setBusy("all");
    const { error: failure } = await supabase.auth.signOut({ scope: "global" });
    setBusy("");
    if (failure) setError(failure.message);
    else router.push("/login");
  }

  return (
    <div className="settings-group">
      <h3><Icon name="logout" size={17} /> Where you&apos;re logged in</h3>
      <p className="settings-help">Don&apos;t recognize one? Log it out, then change your password.</p>
      {sessions && sessions.length > 0 && (
        <ul className="security-list">
          {sessions.map(session => (
            <li key={session.id}>
              <span>
                <strong>{deviceName(session.user_agent)} {session.is_current && <span className="security-tag is-good">This device</span>}{session.is_new && <span className="security-tag">New</span>}</strong>
                <small>Logged in {whenText(session.created_at)}. Last active {whenText(session.last_active_at)}.{session.ip && ` IP address ${session.ip}.`}</small>
              </span>
              {!session.is_current && <button type="button" className="button button-outline button-sm" disabled={Boolean(busy)} onClick={() => void logOut(session)} aria-label={`Log out ${deviceName(session.user_agent)}`}>{busy === session.id ? "Logging out..." : "Log out"}</button>}
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="button button-outline button-sm" onClick={() => void logOutAll()} disabled={Boolean(busy)}>{busy === "all" ? "Logging out..." : "Log out of all devices"}</button>
      {error && <p className="settings-error" role="alert">{error}</p>}
    </div>
  );
}

function ConnectedAccounts() {
  const [identities, setIdentities] = useState<UserIdentity[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const { data, error: failure } = await supabase.auth.getUserIdentities();
    if (failure) throw new Error(failure.message);
    return data.identities ?? [];
  }, []);
  useEffect(() => {
    let stale = false;
    load().then(list => { if (!stale) setIdentities(list); }, problem => { if (!stale) setError(messageOf(problem)); });
    return () => { stale = true; };
  }, [load]);

  const google = identities?.find(item => item.provider === "google");

  async function change() {
    setBusy(true);
    setError("");
    try {
      if (google) {
        if (!window.confirm("Disconnect Google? You'll need your email and password to log in.")) return;
        const { error: failure } = await supabase.auth.unlinkIdentity(google);
        if (failure) throw new Error(failure.message);
        setIdentities(await load());
      } else {
        const { error: failure } = await supabase.auth.linkIdentity({ provider: "google", options: { redirectTo: `${window.location.origin}/settings` } });
        if (failure) throw new Error(/manual linking/i.test(failure.message) ? "Connecting accounts isn't turned on yet." : failure.message);
      }
    } catch (problem) {
      setError(messageOf(problem));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="settings-group">
      <h3><Icon name="link" size={17} /> Connected accounts</h3>
      <p className="settings-help">Other accounts you can log in with. They can&apos;t see your messages or post for you.</p>
      {identities && (
        <ul className="security-list">
          <li>
            <span><strong>Google</strong><small>{google ? google.identity_data?.email ?? "Connected" : "Not connected"}</small></span>
            {google && identities.length < 2
              ? <small className="security-only">Your only way to log in</small>
              : <button type="button" className="button button-outline button-sm" disabled={busy} onClick={() => void change()}>{google ? "Disconnect" : "Connect"}</button>}
          </li>
        </ul>
      )}
      {error && <p className="settings-error" role="alert">{error}</p>}
    </div>
  );
}

function Activity() {
  const [events, setEvents] = useState<SecurityEvent[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let stale = false;
    securityEvents().then(list => { if (!stale) setEvents(list); }, problem => { if (!stale) setError(messageOf(problem)); });
    return () => { stale = true; };
  }, []);

  return (
    <div className="settings-group settings-last">
      <h3><Icon name="info" size={17} /> Security activity and emails</h3>
      <p className="settings-help">Got an email about your account? If it isn&apos;t listed here, it may be fake. Bandmates never asks for your password or a code by email or message.</p>
      {events?.length === 0 && <p className="settings-status">Nothing yet.</p>}
      {events && events.length > 0 && (
        <ul className="security-list">
          {events.map(event => <li key={event.id}><span><strong>{eventLabel(event)}</strong><small>{whenText(event.created_at)}{event.detail && `. ${event.detail}`}</small></span></li>)}
        </ul>
      )}
      {error && <p className="settings-error" role="alert">{error}</p>}
    </div>
  );
}
