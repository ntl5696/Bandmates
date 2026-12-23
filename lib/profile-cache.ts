import { supabase } from "./supabase";
import type { Profile } from "./profiles";

export type MiniProfile = Pick<Profile, "id" | "username" | "name" | "show_name" | "avatar_url" | "area">;

// Names and pictures are looked up once per visit, however many posts and comments show them.
const cache = new Map<string, Promise<MiniProfile | undefined>>();

/** The profiles for these ids, fetching only the ones not seen yet. Missing ids are left out. */
export async function getProfiles(ids: (string | null | undefined)[]) {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  const missing = wanted.filter(id => !cache.has(id));
  if (missing.length) {
    const request = Promise.resolve(supabase.from("profiles").select("id, username, name, show_name, avatar_url, area").in("id", missing)
      .then(({ data, error }) => {
        if (error) throw error;
        return new Map((data as MiniProfile[]).map(profile => [profile.id, profile]));
      }));
    for (const id of missing) {
      // A failed lookup is forgotten, so it's tried again next time.
      cache.set(id, request.then(found => found.get(id), () => { cache.delete(id); return undefined; }));
    }
  }
  const found = await Promise.all(wanted.map(id => cache.get(id)!));
  return new Map(found.filter((profile): profile is MiniProfile => Boolean(profile)).map(profile => [profile.id, profile]));
}

/** After you save your profile, show the new name and picture. */
export function forgetProfile(id: string) {
  cache.delete(id);
}
