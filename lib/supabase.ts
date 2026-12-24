import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

/** Fired when the database refuses this login (see check_request in supabase/security.sql). */
export const LOGIN_REFUSED_EVENT = "bandmates:login-refused";
export type LoginProblem = "mfa_required" | "session_ended";

const fetchAndCheck: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  if (typeof window !== "undefined" && (response.status === 401 || response.status === 403)) {
    const { hint } = await response.clone().json().catch(() => ({})) as { hint?: string };
    if (hint === "mfa_required" || hint === "session_ended") {
      window.dispatchEvent(new CustomEvent<LoginProblem>(LOGIN_REFUSED_EVENT, { detail: hint }));
    }
  }
  return response;
};

export const supabase = createClient(url, key, { global: { fetch: fetchAndCheck } });

/**
 * Checks a password without touching the login in use: signing in again with the main client
 * would replace it with one that hasn't passed two-step login. Returns the error, if any.
 */
export async function checkPassword(email: string, password: string) {
  const checker = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "bandmates-password-check" },
  });
  const { error } = await checker.auth.signInWithPassword({ email, password });
  if (!error) await checker.auth.signOut({ scope: "local" });
  return error;
}
