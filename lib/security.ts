import type { PostgrestError } from "@supabase/supabase-js";
import { supabase } from "./supabase";

export type LoginSession = {
  id: string;
  created_at: string;
  last_active_at: string;
  user_agent: string | null;
  ip: string | null;
  is_current: boolean;
  /** Made after this login, and nobody has said it was them. */
  is_new: boolean;
};
export type SecurityEvent = { id: string; kind: string; detail: string; created_at: string };

export function securityErrorMessage(error: PostgrestError | Error) {
  const code = "code" in error ? error.code : "";
  if (["42P01", "42703", "42883", "PGRST202", "PGRST204", "PGRST205"].includes(code)) {
    return "This isn't set up in the database yet. Run supabase/security.sql in the Supabase SQL Editor.";
  }
  return error.message;
}

async function rpc<T>(name: string, args?: Record<string, unknown>) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(securityErrorMessage(error));
  return data as T;
}

/** Fired when a device is logged out or confirmed, so the list and the alert stay in step. */
export const SESSIONS_CHANGED_EVENT = "bandmates:sessions-changed";
const sessionsChanged = () => window.dispatchEvent(new Event(SESSIONS_CHANGED_EVENT));

export const mySessions = async () => (await rpc<LoginSession[] | null>("my_sessions")) ?? [];
export async function endSession(session: string) { await rpc<void>("end_session", { session }); sessionsChanged(); }
export async function approveSession(session: string) { await rpc<void>("approve_session", { session }); sessionsChanged(); }
export const makeRecoveryCodes = () => rpc<string[]>("make_recovery_codes");
export const recoveryCodesLeft = () => rpc<number>("recovery_codes_left");
export const redeemRecoveryCode = (code: string) => rpc<"ok" | "wrong" | "too_many">("use_recovery_code", { code });

export async function securityEvents() {
  const { data, error } = await supabase.from("security_events").select("id, kind, detail, created_at").order("created_at", { ascending: false }).limit(20);
  if (error) throw new Error(securityErrorMessage(error));
  return data as SecurityEvent[];
}

const EVENT_LABELS: Record<string, string> = {
  password_changed: "Password changed",
  email_changed: "Email changed",
  login_email_sent: "We emailed you a login or password reset link",
  email_change_email_sent: "We emailed you a link to confirm a new email",
  two_step_on: "Two-step login turned on",
  two_step_off: "Two-step login turned off",
  recovery_codes_made: "New recovery codes made",
  recovery_code_used: "Recovery code used to log in",
  device_logged_out: "A device was logged out",
};
export const eventLabel = (event: SecurityEvent) => EVENT_LABELS[event.kind] ?? "Security change";

/** "Chrome on Windows", from what the browser says about itself. */
export function deviceName(agent: string | null) {
  if (!agent) return "Unknown device";
  const browser = /Edg(?:e|A|iOS)?\//.test(agent) ? "Edge" : /OPR\//.test(agent) ? "Opera" : /SamsungBrowser/.test(agent) ? "Samsung Internet"
    : /Firefox|FxiOS/.test(agent) ? "Firefox" : /Chrome|CriOS/.test(agent) ? "Chrome" : /Safari/.test(agent) ? "Safari" : "";
  const system = /iPhone/.test(agent) ? "iPhone" : /iPad/.test(agent) ? "iPad" : /Android/.test(agent) ? "Android" : /Windows/.test(agent) ? "Windows"
    : /Mac OS X|Macintosh/.test(agent) ? "Mac" : /CrOS/.test(agent) ? "Chromebook" : /Linux/.test(agent) ? "Linux" : "";
  return browser && system ? `${browser} on ${system}` : browser || system || "Unknown device";
}

export const whenText = (iso: string) => new Date(iso).toLocaleString([], { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

/** The app the member enters codes from, once it's set up. */
export async function authenticatorFactor() {
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) throw new Error(error.message);
  return data.totp[0] ?? null;
}

/** Checks a 6-digit code. On success this login counts as fully confirmed. */
export async function confirmCode(factorId: string, code: string) {
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.replace(/\D/g, "") });
  if (error) throw new Error(/invalid/i.test(error.message) ? "That code didn't work. Codes change every 30 seconds, so try the newest one." : error.message);
}
