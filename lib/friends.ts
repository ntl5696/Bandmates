import type { PostgrestError } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import type { Profile } from "./profiles";

export type Friendship = {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: "pending" | "accepted";
  created_at: string;
  /** A note sent with a request. It becomes the first message of your chat once accepted. */
  message?: string | null;
};

/** How a suggested musician was matched: by measured distance, or by the words of their location. */
export type NearbyMatch = "distance" | "city" | "region" | "country" | null;
export type NearbyProfile = Profile & { distance_km: number | null; match: NearbyMatch; mutual_count: number };

/** Fired after a friend request is sent, accepted or removed, so the header badge and pages stay in step. */
export const FRIENDS_CHANGED_EVENT = "bandmates:friends-changed";
const changed = () => window.dispatchEvent(new Event(FRIENDS_CHANGED_EVENT));

/**
 * Your own friendships and requests. Other members' accepted friendships are visible too
 * (for friend lists on profiles), so always filter to yours.
 */
export function myFriendships(me: string) {
  return supabase.from("friendships").select("*")
    .or(`requester_id.eq.${me},addressee_id.eq.${me}`)
    .order("created_at", { ascending: false });
}

/** The friendship or request between you and one other person, if there is one. */
export async function friendshipWith(me: string, other: string) {
  const { data, error } = await supabase.from("friendships").select("*")
    .or(`and(requester_id.eq.${me},addressee_id.eq.${other}),and(requester_id.eq.${other},addressee_id.eq.${me})`)
    .maybeSingle();
  if (error) throw new Error(friendshipErrorMessage(error));
  return (data ?? undefined) as Friendship | undefined;
}

/** How many friends you share with each of these people. */
export async function mutualFriendCounts(people: string[]) {
  if (!people.length) return new Map<string, number>();
  const { data, error } = await supabase.rpc("mutual_friend_counts", { people });
  if (error) throw new Error(friendshipErrorMessage(error));
  return new Map((data as { id: string; mutual_count: number }[]).map(row => [row.id, row.mutual_count]));
}

export const mutualNote = (count: number | undefined) =>
  count ? `${count} mutual ${count === 1 ? "friend" : "friends"}` : undefined;

// Suggestions you've removed, kept in this browser like a "hide" on a social feed.
const DISMISSED_KEY = "bandmates:dismissed-suggestions";

export function dismissedSuggestions(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

export function dismissSuggestion(id: string) {
  const ids = dismissedSuggestions().add(id);
  localStorage.setItem(DISMISSED_KEY, JSON.stringify([...ids].slice(-500)));
}

/** Where you stand with someone, from your side. */
export type FriendState = "none" | "friends" | "sent" | "received";

export function friendStateOf(friendship: Friendship | undefined, me: string): FriendState {
  if (!friendship) return "none";
  if (friendship.status === "accepted") return "friends";
  return friendship.requester_id === me ? "sent" : "received";
}

export const otherPerson = (friendship: Friendship, me: string) =>
  friendship.requester_id === me ? friendship.addressee_id : friendship.requester_id;

export const REQUEST_NOTE_LIMIT = 500;

export async function sendFriendRequest(addresseeId: string, message = "") {
  const note = message.trim().slice(0, REQUEST_NOTE_LIMIT) || null;
  const { data, error } = await supabase.from("friendships").insert({ addressee_id: addresseeId, ...(note ? { message: note } : {}) }).select().single();
  if (error) throw new Error(friendshipErrorMessage(error));
  changed();
  return data as Friendship;
}

export async function acceptFriendRequest(friendshipId: string) {
  const { data, error } = await supabase.from("friendships")
    .update({ status: "accepted", responded_at: new Date().toISOString() })
    .eq("id", friendshipId).select().single();
  if (error) throw new Error(friendshipErrorMessage(error));
  changed();
  return data as Friendship;
}

/** Declines, cancels or unfriends: all of them remove the friendship. */
export async function removeFriendship(friendshipId: string) {
  const { error } = await supabase.from("friendships").delete().eq("id", friendshipId);
  if (error) throw new Error(friendshipErrorMessage(error));
  changed();
}

export function friendshipErrorMessage(error: PostgrestError | Error) {
  const code = "code" in error ? error.code : "";
  // Missing table or function, or a profile without the coordinate columns.
  const notSetUp = ["42P01", "42703", "42883", "PGRST202", "PGRST204", "PGRST205"].includes(code)
    || (/friendships|nearby_musicians|mutual_friend_counts|latitude|longitude/.test(error.message) && /exist|find/.test(error.message));
  if (notSetUp) {
    return "Friends aren't set up in the database yet. Run supabase/friends.sql in the Supabase SQL Editor.";
  }
  if (code === "23505") return "You already have a friend request with this musician. Refresh to see it.";
  if (code === "23503") return "Create your profile before adding friends.";
  return error.message;
}

/** Great-circle distance between two points, in kilometres. */
export function distanceKm(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = radians(b.latitude - a.latitude);
  const dLon = radians(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function distanceBetween(a: Profile | null | undefined, b: Profile) {
  if (a?.latitude == null || a.longitude == null || b.latitude == null || b.longitude == null) return null;
  return distanceKm({ latitude: a.latitude, longitude: a.longitude }, { latitude: b.latitude, longitude: b.longitude });
}

// Countries that give road distances in miles.
const MILE_COUNTRIES = ["united states", "united kingdom", "liberia", "myanmar"];

/** Miles for people who live where miles are used, kilometres for everyone else. */
export function usesMiles(area: string | undefined) {
  const country = area?.split(",").pop()?.trim().toLowerCase() ?? "";
  return MILE_COUNTRIES.includes(country);
}

export function formatDistance(km: number, miles: boolean) {
  if (km < 8) return "Same area";
  const value = miles ? km / 1.609344 : km;
  const rounded = value < 100 ? Math.round(value) : Math.round(value / 10) * 10;
  return `${rounded.toLocaleString()} ${miles ? "mi" : "km"} away`;
}

export function nearbyNote(profile: NearbyProfile, miles: boolean) {
  if (profile.distance_km != null) return formatDistance(profile.distance_km, miles);
  if (profile.match === "city") return "In your city";
  if (profile.match === "region") return "In your region";
  if (profile.match === "country") return "In your country";
  return undefined;
}
