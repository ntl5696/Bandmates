"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Icon from "./Icon";
import { approveSession, deviceName, endSession, mySessions, SESSIONS_CHANGED_EVENT, whenText, type LoginSession } from "../lib/security";
import { useUser } from "../lib/useUser";

const CHECK_EVERY = 5 * 60 * 1000;

/** "New login. Was this you?" on your other devices, whenever your account is signed in to. */
export default function LoginAlert() {
  const userId = useUser()?.id;
  const router = useRouter();
  const [found, setFound] = useState<{ userId: string; login: LoginSession | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!userId) return;
    let stale = false;
    const check = () => {
      if (document.visibilityState !== "visible") return;
      // Quiet when it fails: it isn't urgent, and it's checked again soon.
      mySessions().then(list => { if (!stale) setFound({ userId, login: list.find(item => item.is_new) ?? null }); }, () => {});
    };
    check();
    const timer = setInterval(check, CHECK_EVERY);
    document.addEventListener("visibilitychange", check);
    window.addEventListener(SESSIONS_CHANGED_EVENT, check);
    return () => { stale = true; clearInterval(timer); document.removeEventListener("visibilitychange", check); window.removeEventListener(SESSIONS_CHANGED_EVENT, check); };
  }, [userId]);

  const login = userId && found?.userId === userId ? found.login : null;
  if (!login) return null;

  async function answer(mine: boolean) {
    if (!login) return;
    setBusy(true);
    setError("");
    try {
      await (mine ? approveSession(login.id) : endSession(login.id));
      setFound(null);
      if (!mine) router.push("/settings#account");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="login-alert" role="alert" aria-label="New login">
      <Icon name="shield" size={22} />
      <div>
        <strong>New login to your account. Was this you?</strong>
        <p>{deviceName(login.user_agent)}, {whenText(login.created_at)}{login.ip && ` (IP address ${login.ip})`}</p>
        {error && <p className="settings-error">{error}</p>}
      </div>
      <div className="login-alert-actions">
        <button type="button" className="button button-outline button-sm" disabled={busy} onClick={() => void answer(true)}>Yes, it was me</button>
        <button type="button" className="button button-primary button-sm" disabled={busy} onClick={() => void answer(false)}>No, log it out</button>
      </div>
    </section>
  );
}
