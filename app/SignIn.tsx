"use client";

import Icon from "./Icon";
import Link from "next/link";
import { useState } from "react";
import { passkeyErrorMessage, PASSKEYS_ON } from "../lib/passkeys";
import { supabase } from "../lib/supabase";
import { useUser } from "../lib/useUser";

type AuthMode = "sign-in" | "sign-up" | "forgot-password" | "email-link";
type OAuthProvider = "google";

const modeCopy: Record<AuthMode, { title: string; description: string; button: string }> = {
  "sign-in": { title: "Welcome back.", description: "Sign in to pick up where the music left off.", button: "Sign in" },
  "sign-up": { title: "Find your people.", description: "Create an account and meet musicians around the world.", button: "Create account" },
  "forgot-password": { title: "Reset your password.", description: "We'll email you a secure link to choose a new password.", button: "Send reset link" },
  "email-link": { title: "Sign in with a link.", description: "We'll send a one-time sign-in link to your inbox.", button: "Email me a sign-in link" },
};

export default function SignIn() {
  const user = useUser();
  const [mode, setMode] = useState<AuthMode>("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [note, setNote] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [working, setWorking] = useState(false);

  function switchMode(nextMode: AuthMode) {
    setMode(nextMode);
    setNote("");
    setErrorMessage("");
    setPassword("");
    setConfirmPassword("");
    setShowPassword(false);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNote("");
    setErrorMessage("");

    if (mode === "sign-up" && password !== confirmPassword) {
      setErrorMessage("Those passwords don't match. Please check and try again.");
      return;
    }

    setWorking(true);
    try {
      const cleanEmail = email.trim();
      const redirectTo = `${window.location.origin}/discover`;

      if (mode === "sign-in") {
        const { error } = await supabase.auth.signInWithPassword({ email: cleanEmail, password });
        if (error) setErrorMessage(error.message);
        else setNote("You're signed in. Welcome back!");
      } else if (mode === "sign-up") {
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: { emailRedirectTo: `${window.location.origin}/welcome` },
        });
        if (error) setErrorMessage(error.message);
        else setNote(data.session ? "Your account is ready. Let's set it up..." : "Check your email to confirm your account, then we'll help you set up your profile.");
      } else if (mode === "forgot-password") {
        const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
          redirectTo: `${window.location.origin}/update-password`,
        });
        if (error) setErrorMessage(error.message);
        else setNote("If an account exists for that email, we've sent a password reset link.");
      } else {
        const { error } = await supabase.auth.signInWithOtp({
          email: cleanEmail,
          options: { emailRedirectTo: redirectTo },
        });
        if (error) setErrorMessage(error.message);
        else setNote("Check your email for the sign-in link.");
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Something went wrong. Please try again.");
    } finally {
      setWorking(false);
    }
  }

  async function signInWith(provider: OAuthProvider) {
    setWorking(true);
    setNote("");
    setErrorMessage("");
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider,
        options: { redirectTo: `${window.location.origin}/discover` },
      });
      if (error) setErrorMessage(error.message);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : `Could not connect with ${provider}. Please try again.`);
    } finally {
      setWorking(false);
    }
  }

  async function signInWithPasskey() {
    setWorking(true);
    setNote("");
    setErrorMessage("");
    try {
      const { error } = await supabase.auth.signInWithPasskey();
      if (error) setErrorMessage(passkeyErrorMessage(error));
    } catch (error) {
      setErrorMessage(error instanceof Error ? passkeyErrorMessage(error) : "Could not use your passkey. Please try again.");
    } finally {
      setWorking(false);
    }
  }

  if (user === undefined) return <p className="page-loading" role="status">Checking your sign-in...</p>;
  if (user) return <div className="signin-return"><p role="status">You&apos;re already signed in. Your next bandmate is waiting.</p><Link className="button button-primary" href="/discover">Go to discover <Icon name="arrow-right" /></Link></div>;

  const copy = modeCopy[mode];
  const passwordMode = mode === "sign-in" || mode === "sign-up";
  const socialMode = mode === "sign-in" || mode === "sign-up";

  return (
    <div className="auth-controls">
      <div className="auth-mode-heading">
        <h2>{copy.title}</h2>
        <p className="auth-intro">{copy.description}</p>
      </div>

      {socialMode && (
        <>
          <div className="oauth-buttons">
            <button type="button" className="oauth-button" disabled={working} onClick={() => signInWith("google")}><span className="oauth-mark google-mark" aria-hidden="true">G</span>Continue with Google</button>
            {PASSKEYS_ON && mode === "sign-in" && <button type="button" className="oauth-button" disabled={working} onClick={() => void signInWithPasskey()}><Icon name="key" size={18} />Sign in with a passkey</button>}
          </div>
          <div className="auth-divider"><span>or continue with email</span></div>
        </>
      )}

      <form className="signin-form" onSubmit={submit}>
        <label htmlFor="signin-email">Email address</label>
        <input id="signin-email" type="email" name="email" autoComplete="email" placeholder="you@example.com" required value={email} onChange={event => setEmail(event.target.value)} />

        {passwordMode && (
          <>
            <label htmlFor="signin-password">{mode === "sign-up" ? "Create a password" : "Password"}</label>
            <div className="password-field">
              <input
                id="signin-password"
                type={showPassword ? "text" : "password"}
                name="password"
                autoComplete={mode === "sign-up" ? "new-password" : "current-password"}
                minLength={mode === "sign-up" ? 8 : undefined}
                required
                value={password}
                onChange={event => setPassword(event.target.value)}
              />
              <button className="password-visibility" type="button" aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}>{showPassword ? "Hide" : "Show"}</button>
            </div>
            {mode === "sign-up" && (
              <>
                <p className="password-help">Use at least 8 characters.</p>
                <label htmlFor="confirm-password">Confirm password</label>
                <input id="confirm-password" type={showPassword ? "text" : "password"} name="confirm-password" autoComplete="new-password" minLength={8} required value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} />
              </>
            )}
            {mode === "sign-in" && <button className="auth-inline-link forgot-link" type="button" onClick={() => switchMode("forgot-password")}>Forgot password?</button>}
          </>
        )}

        <button className="button button-primary signin-button" disabled={working}>{working ? "Please wait..." : copy.button} <Icon name="arrow-right" /></button>
        <p className="form-note" role="status" aria-live="polite">{note}</p>
        {errorMessage && <p className="error-state" role="alert">{errorMessage}</p>}
      </form>

      {mode === "sign-in" && <p className="auth-switch">New to Bandmates? <button className="auth-inline-link" type="button" onClick={() => switchMode("sign-up")}>Create an account</button></p>}
      {mode === "sign-up" && <p className="auth-switch">Already have an account? <button className="auth-inline-link" type="button" onClick={() => switchMode("sign-in")}>Sign in</button></p>}
      {(mode === "forgot-password" || mode === "email-link") && <p className="auth-switch"><button className="auth-inline-link" type="button" onClick={() => switchMode("sign-in")}>Back to password sign in</button></p>}
      {mode === "sign-in" && <p className="auth-footnote"><button className="auth-inline-link" type="button" onClick={() => switchMode("email-link")}>Email me a sign-in link instead</button></p>}
    </div>
  );
}
