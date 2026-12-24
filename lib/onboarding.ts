import type { User } from "@supabase/supabase-js";
import { supabase } from "./supabase";

/** The setup steps new members go through at /welcome, in order. */
export const SETUP_STEPS = ["account", "city", "photo", "sound", "about", "privacy", "display", "people"] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

/** The first step after the profile exists. It and the steps after it can be skipped. */
export const FIRST_OPTIONAL_STEP: SetupStep = "photo";
export const isOptionalStep = (step: SetupStep) => SETUP_STEPS.indexOf(step) >= SETUP_STEPS.indexOf(FIRST_OPTIONAL_STEP);

const savedStep = (user: User | null) => SETUP_STEPS.find(step => step === user?.user_metadata?.onboarding);

/**
 * The setup step this member still has to do, or null when they're finished.
 * Without a profile it's always the start. Members from before setup existed have a
 * profile and no saved step, so they count as finished.
 */
export async function pendingSetupStep(user: User): Promise<SetupStep | null> {
  const { data, error } = await supabase.from("profiles").select("id").eq("id", user.id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return "account";
  if (!savedStep(user)) return null;
  // This browser's copy may be old if they finished on another device, so ask the server.
  const fresh = await supabase.auth.getUser();
  if (fresh.error) throw new Error(fresh.error.message);
  const step = savedStep(fresh.data.user);
  if (!step) return null;
  return isOptionalStep(step) ? step : FIRST_OPTIONAL_STEP;
}

/** Remembers where they are in setup on their account, so they can carry on from any device. */
export async function saveSetupProgress(step: SetupStep) {
  const { error } = await supabase.auth.updateUser({ data: { onboarding: step } });
  if (error) throw new Error(error.message);
}

/** Finishes setup. The guided tour (app/Tour.tsx) starts on the next page. */
export async function finishSetup() {
  const { error } = await supabase.auth.updateUser({ data: { onboarding: "done", tour: "pending" } });
  if (error) throw new Error(error.message);
}

/** Fired by the button in Settings to take the tour again. */
export const START_TOUR_EVENT = "bandmates:start-tour";

/** Whether the tour should start by itself: only for new members who haven't seen or skipped it. */
export async function tourPending(user: User) {
  if (user.user_metadata?.tour !== "pending") return false;
  // They may have seen it on another device since this browser last checked.
  const { data, error } = await supabase.auth.getUser();
  if (error) throw new Error(error.message);
  return data.user.user_metadata?.tour === "pending";
}

export async function finishTour() {
  const { error } = await supabase.auth.updateUser({ data: { tour: "done" } });
  if (error) throw new Error(error.message);
}
