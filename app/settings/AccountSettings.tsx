"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { User } from "@supabase/supabase-js";
import Icon from "../Icon";
import { supabase } from "../../lib/supabase";

const MIN_PASSWORD = 8;
type Note = { text: string; error?: boolean } | null;

function NoteLine({ note }: { note: Note }) {
  if (!note) return <p className="settings-status" role="status" aria-live="polite" />;
  return <p className={note.error ? "settings-error" : "settings-status settings-done"} role={note.error ? "alert" : "status"} aria-live="polite">{note.text}</p>;
}

/** Email and password, like Instagram's "Password and security" and "Personal details". */
export default function AccountSettings({ user }: { user: User }) {
  const providers = new Set((user.identities ?? []).map(identity => identity.provider));
  // People who only sign in with Google have no password to confirm yet.
  const googleOnly = providers.has("google") && !providers.has("email");

  return (
    <section className="settings-panel settings-section" id="account" aria-labelledby="account-heading">
      <div className="settings-section-heading">
        <span className="settings-section-icon" aria-hidden="true"><Icon name="shield" size={20} /></span>
        <div><h2 id="account-heading">Account</h2><p>Your email, password and sign-in.</p></div>
      </div>
      <EmailForm user={user} />
      <PasswordForm user={user} googleOnly={googleOnly} />
      <SignOutEverywhere />
    </section>
  );
}

function EmailForm({ user }: { user: User }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const pending = user.new_email;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const wanted = email.trim().toLowerCase();
    if (wanted === user.email?.toLowerCase()) { setNote({ text: "That's already your email.", error: true }); return; }
    setBusy(true);
    setNote(null);
    const { error } = await supabase.auth.updateUser({ email: wanted }, { emailRedirectTo: `${window.location.origin}/settings` });
    setBusy(false);
    if (error) { setNote({ text: error.message, error: true }); return; }
    setEmail("");
    setNote({ text: `Check ${wanted} for a link to confirm the change. If an email also arrives at ${user.email}, confirm it there too. Your email stays the same until then.` });
  }

  return (
    <form className="profile-form settings-form settings-group" onSubmit={submit}>
      <h3><Icon name="mail" size={17} /> Email</h3>
      <p className="settings-help">Your current email is <strong>{user.email ?? "not set"}</strong>. Only you can see it.</p>
      {pending && <p className="settings-help settings-pending">Waiting for you to confirm <strong>{pending}</strong>. Check that inbox.</p>}
      <label>New email<input type="email" required autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} placeholder="you@example.com" /></label>
      <div className="settings-form-actions">
        <button type="submit" className="button button-primary button-sm" disabled={busy || !email.trim()}>{busy ? "Sending..." : "Change email"}</button>
      </div>
      <NoteLine note={note} />
    </form>
  );
}

function PasswordForm({ user, googleOnly }: { user: User; googleOnly: boolean }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [logOutOthers, setLogOutOthers] = useState(true);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (next.length < MIN_PASSWORD) { setNote({ text: `Use at least ${MIN_PASSWORD} characters.`, error: true }); return; }
    if (next !== confirm) { setNote({ text: "The new passwords don't match.", error: true }); return; }
    if (!googleOnly && next === current) { setNote({ text: "Your new password must be different from your current one.", error: true }); return; }
    setBusy(true);
    setNote(null);
    try {
      // Like Instagram, ask for the current password first, so someone at an unlocked device can't change it.
      if (!googleOnly) {
        if (!user.email) throw new Error("Your account has no email to check the password against.");
        const check = await supabase.auth.signInWithPassword({ email: user.email, password: current });
        if (check.error) throw new Error(/invalid/i.test(check.error.message) ? "Your current password is wrong. If you never set one, use \"Email me a reset link\"." : check.error.message);
      }
      const { error } = await supabase.auth.updateUser({ password: next });
      if (error) throw new Error(/reauthenticat/i.test(error.message) ? "For your security, sign out and back in, then change your password." : error.message);
      if (logOutOthers) await supabase.auth.signOut({ scope: "others" });
      setCurrent(""); setNext(""); setConfirm("");
      setNote({ text: logOutOthers ? "Password changed. You've been logged out everywhere else." : "Password changed." });
    } catch (problem) {
      setNote({ text: problem instanceof Error ? problem.message : "Couldn't change your password.", error: true });
    } finally {
      setBusy(false);
    }
  }

  async function sendReset() {
    if (!user.email) return;
    setNote(null);
    const { error } = await supabase.auth.resetPasswordForEmail(user.email, { redirectTo: `${window.location.origin}/update-password` });
    setNote(error ? { text: error.message, error: true } : { text: `We sent a link to ${user.email}. Open it to choose a new password.` });
  }

  return (
    <form className="profile-form settings-form settings-group" onSubmit={submit}>
      <h3><Icon name="key" size={17} /> Password</h3>
      <p className="settings-help">{googleOnly ? "You sign in with Google. Set a password to also sign in with your email." : `Use at least ${MIN_PASSWORD} characters. A mix of words, numbers and symbols is strongest.`}</p>
      {/* Lets password managers match this form to your account. */}
      <input type="email" name="username" autoComplete="username" value={user.email ?? ""} readOnly hidden />
      {!googleOnly && <label>Current password<input type="password" required autoComplete="current-password" value={current} onChange={event => setCurrent(event.target.value)} /></label>}
      <label>New password<input type="password" required minLength={MIN_PASSWORD} autoComplete="new-password" value={next} onChange={event => setNext(event.target.value)} /></label>
      <label>Confirm new password<input type="password" required minLength={MIN_PASSWORD} autoComplete="new-password" value={confirm} onChange={event => setConfirm(event.target.value)} /></label>
      <label className="consent-label"><input type="checkbox" checked={logOutOthers} onChange={event => setLogOutOthers(event.target.checked)} /><span>Log out of other devices</span></label>
      <div className="settings-form-actions">
        <button type="submit" className="button button-primary button-sm" disabled={busy}>{busy ? "Changing..." : googleOnly ? "Set password" : "Change password"}</button>
        {!googleOnly && <button type="button" className="button button-ghost button-sm" onClick={sendReset}>Email me a reset link</button>}
      </div>
      <NoteLine note={note} />
    </form>
  );
}

function SignOutEverywhere() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function signOutAll() {
    if (!window.confirm("Log out of Bandmates on every device, including this one?")) return;
    setBusy(true);
    const { error } = await supabase.auth.signOut({ scope: "global" });
    setBusy(false);
    if (error) setError(error.message);
    else router.push("/login");
  }
  return (
    <div className="settings-group settings-last">
      <h3><Icon name="logout" size={17} /> Where you&apos;re logged in</h3>
      <p className="settings-help">Lost a phone or used a shared computer? Log out everywhere at once.</p>
      <button type="button" className="button button-outline button-sm" onClick={signOutAll} disabled={busy}>{busy ? "Logging out..." : "Log out of all devices"}</button>
      {error && <p className="settings-error" role="alert">{error}</p>}
    </div>
  );
}
