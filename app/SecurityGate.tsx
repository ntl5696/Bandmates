"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import BrandMark from "./BrandMark";
import Icon from "./Icon";
import { authenticatorFactor, confirmCode, redeemRecoveryCode } from "../lib/security";
import { LOGIN_REFUSED_EVENT, supabase, type LoginProblem } from "../lib/supabase";

/**
 * Shows the two-step login screen instead of the site until a code is entered, and signs
 * this device out when it was logged out from another one. The database enforces both.
 */
export default function SecurityGate({ children }: { children: ReactNode }) {
  const [locked, setLocked] = useState(false);
  const [notice, setNotice] = useState<ReactNode>(null);

  const check = useCallback(async () => {
    const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error) { console.error("Could not check two-step login:", error.message); return; }
    setLocked(data.nextLevel === "aal2" && data.currentLevel !== "aal2");
  }, []);

  useEffect(() => {
    // Supabase must finish handling the change before it can be asked anything else.
    const { data } = supabase.auth.onAuthStateChange(() => { setTimeout(() => void check(), 0); });
    let handling = false;
    const onRefused = async (event: Event) => {
      if (handling) return;
      handling = true;
      if ((event as CustomEvent<LoginProblem>).detail === "session_ended") {
        const { data: current } = await supabase.auth.getSession();
        if (current.session) {
          await supabase.auth.signOut({ scope: "local" });
          setNotice(<>This device was logged out. <Link href="/login">Sign in again</Link></>);
        }
      } else {
        // Two-step login was turned on elsewhere: get the up-to-date account, then ask for a code.
        await supabase.auth.refreshSession();
        await check();
      }
      handling = false;
    };
    window.addEventListener(LOGIN_REFUSED_EVENT, onRefused);
    return () => { data.subscription.unsubscribe(); window.removeEventListener(LOGIN_REFUSED_EVENT, onRefused); };
  }, [check]);

  return (
    <>
      {locked ? <CodeScreen onRecovered={() => {
        setLocked(false);
        setNotice(<>Two-step login is now off. <Link href="/settings#security" onClick={() => setNotice(null)}>Set it up again</Link></>);
      }} /> : children}
      {notice && (
        <div className="security-notice" role="status">
          <Icon name="shield" size={18} /><span>{notice}</span>
          <button type="button" className="icon-button" onClick={() => setNotice(null)} aria-label="Dismiss" title="Dismiss"><Icon name="x" size={16} /></button>
        </div>
      )}
    </>
  );
}

function CodeScreen({ onRecovered }: { onRecovered: () => void }) {
  const [recovering, setRecovering] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (recovering) {
        const answer = await redeemRecoveryCode(code);
        if (answer === "too_many") throw new Error("Too many tries. Wait 15 minutes, then try again.");
        if (answer === "wrong") throw new Error("That recovery code didn't work. Check it, or try another one.");
        await supabase.auth.refreshSession();
        onRecovered();
      } else {
        const factor = await authenticatorFactor();
        // Turned off from another device in the meantime.
        if (!factor) { await supabase.auth.refreshSession(); return; }
        await confirmCode(factor.id, code);
      }
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "That didn't work. Please try again.");
      setCode("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main id="main-content" className="code-screen" tabIndex={-1}>
      <span className="brand"><BrandMark />bandmates<span className="brand-period">.</span></span>
      <form className="auth-card signin-form" onSubmit={submit}>
        <h1>{recovering ? "Use a recovery code" : "Enter your code"}</h1>
        <p className="auth-intro">{recovering
          ? "Enter one of the codes you saved when you set up two-step login. This turns two-step login off, so you can set it up again."
          : "Open your authenticator app and enter the 6-digit code for Bandmates."}</p>
        <label htmlFor="two-step-code">{recovering ? "Recovery code" : "6-digit code"}</label>
        <input key={String(recovering)} id="two-step-code" autoFocus required autoComplete={recovering ? "off" : "one-time-code"} inputMode={recovering ? "text" : "numeric"}
          maxLength={recovering ? 20 : 7} placeholder={recovering ? "xxxx-xxxx-xxxx" : "123456"} value={code} onChange={event => setCode(event.target.value)} />
        <button className="button button-primary signin-button" disabled={busy || !code.trim()}>{busy ? "Checking..." : "Continue"}</button>
        {error && <p className="error-state" role="alert">{error}</p>}
        <p className="auth-switch"><button type="button" className="auth-inline-link" onClick={() => { setRecovering(!recovering); setCode(""); setError(""); }}>{recovering ? "Use my authenticator app" : "Lost your phone? Use a recovery code"}</button></p>
        <p className="auth-footnote"><button type="button" className="auth-inline-link" onClick={() => void supabase.auth.signOut({ scope: "local" })}>Sign out</button></p>
      </form>
    </main>
  );
}
