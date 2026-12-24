"use client";

import { useCallback, useEffect, useState } from "react";
import type { PasskeyListItem } from "@supabase/supabase-js";
import Icon from "../Icon";
import { passkeyErrorMessage } from "../../lib/passkeys";
import { deviceName, whenText } from "../../lib/security";
import { supabase } from "../../lib/supabase";

/** Logging in with a fingerprint, face or screen lock. */
export default function Passkeys() {
  const [passkeys, setPasskeys] = useState<PasskeyListItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const { data, error: failure } = await supabase.auth.passkey.list();
    if (failure) throw new Error(failure.message);
    return data;
  }, []);
  useEffect(() => {
    let stale = false;
    load().then(list => { if (!stale) setPasskeys(list); }, problem => { if (!stale) setError(problem.message); });
    return () => { stale = true; };
  }, [load]);

  async function run(work: () => Promise<string>) {
    setBusy(true);
    setError("");
    try {
      const problem = await work();
      if (problem) setError(problem);
      setPasskeys(await load());
    } catch (problem) {
      setError(problem instanceof Error ? passkeyErrorMessage(problem) : "Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const add = () => run(async () => {
    const { data, error: failure } = await supabase.auth.registerPasskey();
    if (failure) return passkeyErrorMessage(failure);
    if (data && !data.friendly_name) await supabase.auth.passkey.update({ passkeyId: data.id, friendlyName: deviceName(navigator.userAgent) });
    return "";
  });
  const remove = (passkey: PasskeyListItem) => run(async () => {
    if (!window.confirm("Remove this passkey? You won't be able to log in with it anymore.")) return "";
    const { error: failure } = await supabase.auth.passkey.delete({ passkeyId: passkey.id });
    return failure?.message ?? "";
  });

  return (
    <div className="settings-group">
      <h3><Icon name="key" size={17} /> Passkeys</h3>
      <p className="settings-help">Log in with your fingerprint, face or screen lock instead of a password. Passkeys can&apos;t be stolen by fake sites.</p>
      {passkeys && passkeys.length > 0 && (
        <ul className="security-list">
          {passkeys.map(passkey => (
            <li key={passkey.id}>
              <span><strong>{passkey.friendly_name || "Passkey"}</strong><small>Added {whenText(passkey.created_at)}{passkey.last_used_at && `. Last used ${whenText(passkey.last_used_at)}`}</small></span>
              <button type="button" className="button button-outline button-sm" disabled={busy} onClick={() => void remove(passkey)}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="button button-outline button-sm" disabled={busy} onClick={() => void add()}>{busy ? "One moment..." : "Add a passkey"}</button>
      {error && <p className="settings-error" role="alert">{error}</p>}
    </div>
  );
}
