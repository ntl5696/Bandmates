"use client";

import Icon from "../Icon";
import Link from "next/link";
import { useState } from "react";
import { useUser } from "../../lib/useUser";
import { supabase } from "../../lib/supabase";

export default function UpdatePasswordPage() {
  const user = useUser();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [message, setMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [complete, setComplete] = useState(false);

  async function updatePassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setErrorMessage("");
    if (password !== confirmPassword) {
      setErrorMessage("Those passwords don't match. Please check and try again.");
      return;
    }

    setSaving(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) setErrorMessage(error.message);
      else {
        // Whoever knew the old password shouldn't stay logged in.
        const others = await supabase.auth.signOut({ scope: "others" });
        setComplete(true);
        setMessage(others.error
          ? "Your password has been updated. We couldn't log out your other devices, so check them in Settings."
          : "Your password has been updated, and your other devices were logged out.");
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not update your password. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  if (user === undefined) return <p className="page-loading" role="status">Checking your reset link...</p>;

  return (
    <section className="password-reset-page">
      <Link className="back-link" href="/login"><Icon name="arrow-left" size={16} /> Back to sign in</Link>
      <span className="eyebrow">ACCOUNT SECURITY</span>
      <h1>{user ? "Choose a new password." : "Reset link unavailable."}</h1>
      {user ? (
        complete ? (
          <div className="reset-success">
            <p className="form-note" role="status">{message}</p>
            <Link className="button button-primary" href="/discover">Continue to Bandmates <Icon name="arrow-right" /></Link>
          </div>
        ) : (
          <form className="signin-form" onSubmit={updatePassword}>
            <p className="auth-intro">Create a new password with at least 8 characters.</p>
            <label htmlFor="new-password">New password</label>
            <input id="new-password" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={event => setPassword(event.target.value)} />
            <label htmlFor="confirm-new-password">Confirm new password</label>
            <input id="confirm-new-password" type="password" autoComplete="new-password" minLength={8} required value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} />
            <button className="button button-primary signin-button" disabled={saving}>{saving ? "Updating..." : "Update password"} <Icon name="arrow-right" /></button>
            {errorMessage && <p className="error-state" role="alert">{errorMessage}</p>}
          </form>
        )
      ) : (
        <div className="reset-unavailable">
          <p className="auth-intro">This reset link may have expired or already been used. Request a new one to try again.</p>
          <Link className="button button-primary" href="/login">Request a new link <Icon name="arrow-right" /></Link>
        </div>
      )}
    </section>
  );
}
