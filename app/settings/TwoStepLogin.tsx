"use client";

import { useCallback, useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import Icon from "../Icon";
import { authenticatorFactor, confirmCode, makeRecoveryCodes, recoveryCodesLeft } from "../../lib/security";
import { supabase } from "../../lib/supabase";

type View =
  | { name: "loading" } | { name: "off" }
  | { name: "setup"; factorId: string; qr: string; secret: string }
  | { name: "codes"; codes: string[] }
  | { name: "on"; factorId: string; left: number | null }
  | { name: "confirm"; factorId: string; action: "off" | "codes" };

const messageOf = (problem: unknown) => (problem instanceof Error ? problem.message : "Something went wrong. Please try again.");

/** A second step when logging in: a code from an authenticator app, with recovery codes as backup. */
export default function TwoStepLogin({ user }: { user: User }) {
  const [view, setView] = useState<View>({ name: "loading" });
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  const load = useCallback(async (): Promise<View> => {
    const factor = await authenticatorFactor();
    if (!factor) return { name: "off" };
    return { name: "on", factorId: factor.id, left: await recoveryCodesLeft().catch(() => null) };
  }, []);

  useEffect(() => {
    let stale = false;
    load().then(next => { if (!stale) setView(next); }, problem => { if (!stale) { setView({ name: "off" }); setError(messageOf(problem)); } });
    return () => { stale = true; };
  }, [load]);

  async function run(work: () => Promise<View>) {
    setBusy(true);
    setError("");
    setNote("");
    try {
      setView(await work());
    } catch (problem) {
      setError(messageOf(problem));
    } finally {
      setBusy(false);
      setCode("");
    }
  }

  const start = () => run(async () => {
    // Recovery codes need security.sql. Check first, so nobody ends up without a way back in.
    await recoveryCodesLeft();
    const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
    if (listError) throw new Error(listError.message);
    // Left over from a setup that wasn't finished.
    for (const factor of factors.all.filter(item => item.status === "unverified")) await supabase.auth.mfa.unenroll({ factorId: factor.id });
    const { data, error: enrollError } = await supabase.auth.mfa.enroll({ factorType: "totp", issuer: "Bandmates", friendlyName: "Authenticator app" });
    if (enrollError) throw new Error(enrollError.message);
    return { name: "setup", factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
  });

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run(async () => {
      if (view.name === "setup") {
        await confirmCode(view.factorId, code);
        // It's on now, even if making the codes fails.
        setView({ name: "on", factorId: view.factorId, left: 0 });
        return { name: "codes", codes: await makeRecoveryCodes() };
      }
      if (view.name !== "confirm") return view;
      await confirmCode(view.factorId, code);
      if (view.action === "codes") return { name: "codes", codes: await makeRecoveryCodes() };
      const { error: offError } = await supabase.auth.mfa.unenroll({ factorId: view.factorId });
      if (offError) throw new Error(offError.message);
      await supabase.auth.refreshSession();
      setNote("Two-step login is off.");
      return { name: "off" };
    });
  };

  function download(codes: string[]) {
    const file = URL.createObjectURL(new Blob([`Bandmates recovery codes for ${user.email ?? "your account"}\nAny one of these gets you in once. Keep them private.\n\n${codes.join("\n")}\n`], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = file;
    link.download = "bandmates-recovery-codes.txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(file), 1000);
  }

  const codeField = (label: string, button: string) => (
    <form className="profile-form settings-form" onSubmit={submit}>
      <label>{label}<input required inputMode="numeric" autoComplete="one-time-code" maxLength={7} placeholder="123456" value={code} onChange={event => setCode(event.target.value)} /></label>
      <div className="settings-form-actions">
        <button className="button button-primary button-sm" disabled={busy || !code.trim()}>{busy ? "Checking..." : button}</button>
        <button type="button" className="button button-ghost button-sm" disabled={busy} onClick={() => void run(load)}>Cancel</button>
      </div>
    </form>
  );

  return (
    <div className="settings-group" id="two-step">
      <h3><Icon name="phone" size={17} /> Two-step login {view.name === "on" && <span className="security-tag is-good">On</span>}</h3>
      {view.name === "loading" && <p className="settings-help" role="status">Checking...</p>}

      {view.name === "off" && <>
        <p className="settings-help">Ask for a code from an authenticator app when you log in, so a stolen password isn&apos;t enough. Works with Google Authenticator, Microsoft Authenticator, 1Password and others.</p>
        <button type="button" className="button button-primary button-sm" disabled={busy} onClick={() => void start()}>{busy ? "One moment..." : "Turn on"}</button>
      </>}

      {view.name === "setup" && <>
        <p className="settings-help">Scan this with your authenticator app, then enter the 6-digit code it shows. Your other devices will be logged out.</p>
        {/* eslint-disable-next-line @next/next/no-img-element -- made for this setup, nothing to optimize */}
        <img className="two-step-qr" src={view.qr} alt="QR code for your authenticator app" width={180} height={180} />
        <p className="settings-help">Can&apos;t scan it? Enter this key instead: <code className="two-step-secret">{view.secret}</code></p>
        {codeField("6-digit code", "Turn on")}
      </>}

      {view.name === "codes" && <>
        <p className="settings-help"><strong>Save these recovery codes now.</strong> They won&apos;t be shown again. If you lose your phone, one of them gets you back in.</p>
        <ul className="recovery-codes">{view.codes.map(item => <li key={item}><code>{item}</code></li>)}</ul>
        <div className="settings-form-actions">
          <button type="button" className="button button-outline button-sm" onClick={() => download(view.codes)}>Download</button>
          <button type="button" className="button button-outline button-sm" onClick={() => navigator.clipboard.writeText(view.codes.join("\n")).then(() => setNote("Copied."), () => setError("Couldn't copy. Select the codes and copy them yourself."))}>Copy</button>
          <button type="button" className="button button-primary button-sm" onClick={() => void run(load)}>I&apos;ve saved them</button>
        </div>
      </>}

      {view.name === "on" && <>
        <p className="settings-help">You&apos;ll be asked for a code from your authenticator app when you log in.{" "}
          {view.left === 0 ? <strong>You have no recovery codes. Make some so you can&apos;t get locked out.</strong> : view.left !== null && `You have ${view.left} recovery codes.`}</p>
        <div className="settings-form-actions">
          <button type="button" className="button button-outline button-sm" onClick={() => { setError(""); setView({ name: "confirm", factorId: view.factorId, action: "codes" }); }}>Make new recovery codes</button>
          <button type="button" className="button button-ghost button-sm" onClick={() => { setError(""); setView({ name: "confirm", factorId: view.factorId, action: "off" }); }}>Turn off</button>
        </div>
      </>}

      {view.name === "confirm" && <>
        <p className="settings-help">{view.action === "off" ? "To turn off two-step login, enter a code from your authenticator app." : "To replace your old recovery codes, enter a code from your authenticator app."}</p>
        {codeField("6-digit code", view.action === "off" ? "Turn off" : "Make new codes")}
      </>}

      {error && <p className="settings-error" role="alert">{error}</p>}
      <p className="settings-status settings-done" role="status">{note}</p>
    </div>
  );
}
