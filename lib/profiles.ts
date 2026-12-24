export type Profile = {
  id: string;
  /** Instagram-style handle, shown everywhere. Missing only before account.sql is run. */
  username?: string;
  /** Their real name. Empty when they chose not to show it. */
  name: string;
  /** Whether their real name shows under their username. */
  show_name?: boolean;
  /** When they last changed their username; null if they never have. */
  username_changed_at?: string | null;
  /** Only friends see their posts. */
  private_account?: boolean;
  /** Who can send them friend requests. Missing before security.sql. */
  friend_requests?: "everyone" | "friends_of_friends" | "nobody";
  /** Whether they're suggested to other people on the Friends page. */
  show_in_suggestions?: boolean;
  area: string;
  instruments: string[];
  genres: string[];
  looking_for: string;
  clip_url: string | null;
  avatar_url?: string | null;
  banner_url?: string | null;
  /** Centre of the city picked from the place list. Missing on profiles saved before friends.sql. */
  latitude?: number | null;
  longitude?: number | null;
  /** Whether they chose to put their city on the Discover map. Missing before map.sql. */
  show_on_map?: boolean;
};

/** Fired after the signed-in member saves their profile, so the header can update right away. */
export const PROFILE_SAVED_EVENT = "bandmates:profile-saved";
export type ProfileSavedDetail = { name: string; avatar_url: string | null; username?: string };

type Named = { username?: string | null; name?: string | null; show_name?: boolean | null } | null | undefined;

/** The name to show for someone: their username, or their name on profiles from before usernames. */
export function handleOf(person: Named, fallback = "bandmate") {
  return person?.username || person?.name?.trim() || fallback;
}

/** Their real name, to show under the username, if they've chosen to show it. */
export function realNameOf(person: Named) {
  const name = person?.name?.trim();
  return person?.username && person.show_name !== false && name ? name : null;
}

export const USERNAME_MAX = 30;

/** Usernames are lowercase; spaces become underscores and anything else not allowed is dropped as you type. */
export function cleanUsername(value: string) {
  return value.toLowerCase().replace(/\s+/g, "_").replace(/[^a-z0-9._]/g, "").slice(0, USERNAME_MAX);
}

/** Why a username can't be used, or null if it's fine (apart from being taken). */
export function usernameProblem(username: string) {
  if (username.length < 3) return "Usernames need at least 3 characters.";
  if (!/^[a-z0-9._]+$/.test(username)) return "Use only letters, numbers, periods and underscores.";
  if (/^\.|\.$/.test(username)) return "Usernames can't start or end with a period.";
  if (username.includes("..")) return "Usernames can't have two periods in a row.";
  return null;
}

/** Names that could pass for the Bandmates team. supabase/security.sql refuses the same ones. */
export function isReservedUsername(username: string) {
  const plain = username.replace(/0/g, "o").replace(/1/g, "i").replace(/[._]/g, "");
  return plain.includes("bandmates") || /^(the)?(admin|administrator|support|help|helpdesk|security|official|moderator|mod|staff|team|system|root)(team)?$/.test(plain);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isProfileId = (value: string) => UUID.test(value);

/** A link to someone's profile, by username like Instagram (bandmates.app/musicians/maya.lopez). */
export function profileHref(person: { id: string; username?: string | null }) {
  return `/musicians/${person.username || person.id}`;
}

/** You can change your username once every this many days (the database enforces it). */
export const USERNAME_COOLDOWN_DAYS = 14;

/** When you can next change your username, or null if you can change it now. */
export function nextUsernameChange(changedAt: string | null | undefined, now = Date.now()) {
  if (!changedAt) return null;
  const next = Date.parse(changedAt) + USERNAME_COOLDOWN_DAYS * 24 * 60 * 60 * 1000;
  return next > now ? new Date(next) : null;
}

/** What to tell someone when saving their profile fails. */
export function profileSaveErrorMessage(error: { message: string; code?: string; hint?: string | null }, username: string) {
  const { message } = error;
  if (["username_cooldown", "username_held", "username_reserved", "blocked_link"].includes(error.hint ?? "")) return message;
  if (isUsernameTaken(error)) return `@${username} is taken. Try another username.`;
  if (/username|show_name|private_account|profiles_name_check|profile_private/.test(message)) return "Usernames and privacy aren't set up in the database yet. Run supabase/account.sql in the Supabase SQL Editor.";
  if (/avatar_url|banner_url/.test(message)) return "Profile pictures aren't set up in the database yet. Run supabase/profile-images.sql in the Supabase SQL Editor.";
  if (/latitude|longitude/.test(message)) return "City locations aren't set up in the database yet. Run supabase/friends.sql in the Supabase SQL Editor.";
  if (/show_on_map/.test(message)) return "The musicians map isn't set up in the database yet. Run supabase/map.sql in the Supabase SQL Editor.";
  return message;
}

/** Whether a save failed because someone else has (or recently had) the username. */
export function isUsernameTaken(error: { message: string; code?: string; hint?: string | null }) {
  return error.hint === "username_held" || (error.code === "23505" && /username/.test(error.message));
}
