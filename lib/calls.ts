import type { PostgrestError } from "@supabase/supabase-js";
import { supabase } from "./supabase";

export type CallKind = "audio" | "video";
export type ActiveCall = { id: string; conversation_id: string; started_by: string | null; kind: CallKind; is_group: boolean; ringing: boolean };
export type CallPerson = { user_id: string; session_id: string };

/** How long a call rings before giving up. calls.sql uses the same time. */
export const RING_MS = 45_000;

export function callErrorMessage(error: PostgrestError | Error) {
  const code = "code" in error ? error.code : "";
  return ["42P01", "42883", "PGRST202", "PGRST205"].includes(code)
    ? "Calls aren't set up in the database yet. Run supabase/calls.sql in the Supabase SQL Editor."
    : error.message;
}

async function rpc<T>(name: string, args?: Record<string, unknown>) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(callErrorMessage(error));
  return data as T;
}

export const activeCalls = () => rpc<ActiveCall[]>("active_calls");
/** Starts a call, or joins the one already going on in the chat. */
export const startCall = (conversationId: string, kind: CallKind, session: string) => rpc<string>("start_call", { conv: conversationId, call_kind: kind, session });
export const joinCall = (call: string, session: string) => rpc<void>("join_call", { call, session });
export const declineCall = (call: string) => rpc<void>("decline_call", { call });
export const callHeartbeat = (call: string, session: string) => rpc<void>("call_heartbeat", { call, session });
export const callPeople = (call: string) => rpc<CallPerson[]>("call_people", { call });

export async function callHasEnded(call: string) {
  const { data, error } = await supabase.from("calls").select("ended_at").eq("id", call).maybeSingle();
  if (error) throw new Error(callErrorMessage(error));
  return !data || data.ended_at !== null;
}

/** Hangs up. Sent so that it still arrives when the page is closing or you've just signed out. */
export async function leaveCall(call: string, session: string, token: string) {
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/leave_call`, {
    method: "POST",
    keepalive: true,
    headers: { apikey: key, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ call, session }),
  });
}

/** Servers that help two browsers find each other. A TURN server is optional; see the README. */
export function iceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [{ urls: "stun:stun.l.google.com:19302" }];
  const turn = process.env.NEXT_PUBLIC_TURN_URL;
  if (turn) {
    servers.push({
      urls: turn.split(",").map(url => url.trim()),
      username: process.env.NEXT_PUBLIC_TURN_USERNAME,
      credential: process.env.NEXT_PUBLIC_TURN_CREDENTIAL,
    });
  }
  return servers;
}
