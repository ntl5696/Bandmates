"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import LocationInput from "../LocationInput";
import DisplayOptions from "../settings/DisplayOptions";
import PrivacySettings from "../settings/PrivacySettings";
import TagPicker from "../TagPicker";
import { blockedLanguageMessage, containsBlockedLanguage } from "../../lib/moderation";
import { COMMON_GENRES, COMMON_INSTRUMENTS } from "../../lib/music-terms";
import { finishSetup, FIRST_OPTIONAL_STEP, isOptionalStep, saveSetupProgress, SETUP_STEPS, type SetupStep } from "../../lib/onboarding";
import { forgetProfile } from "../../lib/profile-cache";
import { cleanUsername, isUsernameTaken, PROFILE_SAVED_EVENT, profileSaveErrorMessage, USERNAME_MAX, usernameProblem, type Profile, type ProfileSavedDetail } from "../../lib/profiles";
import { supabase } from "../../lib/supabase";
import { useUsernameStatus } from "../../lib/useUsernameStatus";
import PeopleStep from "./PeopleStep";
import PhotoStep from "./PhotoStep";

const COPY: Record<SetupStep, { title: string; description: string }> = {
  account: { title: "Create your username", description: "This is how people find you on Bandmates." },
  city: { title: "Where do you play?", description: "We use your city to show you musicians nearby. Never share an address." },
  photo: { title: "Add a profile picture", description: "Help future bandmates recognize you." },
  sound: { title: "What's your sound?", description: "Pick what you play and what you love listening to." },
  about: { title: "Tell people about you", description: "Say who you're hoping to meet, and share something you've made." },
  privacy: { title: "Choose your privacy", description: "Changes save straight away, and you can change them later in Settings." },
  display: { title: "Make it yours", description: "Pick how Bandmates looks on this device." },
  people: { title: "Find your first bandmates", description: "Add a few musicians to get your feed going." },
};

const errorText = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Please try again.");

type SetupWizardProps = { user: User; firstStep: SetupStep; profile: Profile | null };

export default function SetupWizard({ user, firstStep, profile }: SetupWizardProps) {
  const router = useRouter();
  const [step, setStep] = useState(firstStep);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    username: profile?.username ?? "",
    // Google shares a name; people who signed up with email type theirs.
    name: profile?.name ?? (typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name.slice(0, 60) : ""),
    show_name: profile?.show_name ?? true,
    is_adult: Boolean(profile),
    area: profile?.area ?? "",
    latitude: profile?.latitude ?? null,
    longitude: profile?.longitude ?? null,
    show_on_map: profile?.show_on_map ?? false,
    avatar_url: profile?.avatar_url ?? null,
    instruments: profile?.instruments ?? [],
    genres: profile?.genres ?? [],
    looking_for: profile?.looking_for ?? "",
    clip_url: profile?.clip_url ?? "",
  });
  const usernameStatus = useUsernameStatus(user.id, form.username);
  const heading = useRef<HTMLHeadingElement>(null);

  // Start each step at the top, with its title read out to screen readers.
  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [step]);

  const index = SETUP_STEPS.indexOf(step);
  const isLast = index === SETUP_STEPS.length - 1;
  // The profile is created after the city step. Usernames can only change every 14 days
  // after that, so there's no going back to the steps before it.
  const canGoBack = index > 0 && step !== FIRST_OPTIONAL_STEP;

  const change = (changes: Partial<typeof form>) => { setForm(current => ({ ...current, ...changes })); setError(""); };

  function goTo(next: SetupStep) {
    setError("");
    setStep(next);
  }

  function announceProfile(avatar_url: string | null) {
    forgetProfile(user.id);
    window.dispatchEvent(new CustomEvent<ProfileSavedDetail>(PROFILE_SAVED_EVENT, { detail: { name: form.username, avatar_url, username: form.username } }));
  }

  /** Makes the profile from the first two steps. Returns false when it stopped to show a problem. */
  async function createProfile() {
    const realName = form.name.trim();
    const now = new Date().toISOString();
    // Saved first, so someone who leaves halfway through comes back to the steps that are left.
    await saveSetupProgress(FIRST_OPTIONAL_STEP);
    const { error: profileError } = await supabase.from("profiles").upsert({
      id: user.id,
      username: form.username,
      // A hidden name isn't stored on the public profile at all.
      name: form.show_name ? realName : "",
      show_name: form.show_name,
      is_adult: form.is_adult,
      area: form.area,
      latitude: form.latitude,
      longitude: form.longitude,
      show_on_map: form.show_on_map,
      updated_at: now,
    });
    if (profileError) {
      if (isUsernameTaken(profileError)) setStep("account");
      setError(profileSaveErrorMessage(profileError, form.username));
      return false;
    }
    const { error: nameError } = await supabase.from("profile_private").upsert({ id: user.id, full_name: realName, updated_at: now });
    if (nameError) throw new Error(profileSaveErrorMessage(nameError, form.username));
    announceProfile(null);
    return true;
  }

  async function updateProfile(changes: Partial<Profile>) {
    const { error: problem } = await supabase.from("profiles").update({ ...changes, updated_at: new Date().toISOString() }).eq("id", user.id);
    if (problem) throw new Error(profileSaveErrorMessage(problem, form.username));
  }

  /** What stops this step from being finished, if anything. */
  function problemWith(current: SetupStep) {
    if (current === "account") {
      if (containsBlockedLanguage(form.username) || containsBlockedLanguage(form.name)) return blockedLanguageMessage;
      if (usernameStatus === "taken") return `@${form.username} is taken. Try another username.`;
      return usernameProblem(form.username);
    }
    if (current === "city" && form.latitude === null) return "Pick your city from the list that appears as you type.";
    if (current === "about" && containsBlockedLanguage(form.looking_for)) return blockedLanguageMessage;
    return null;
  }

  async function finish() {
    await finishSetup();
    router.replace("/discover");
  }

  /** Moves on, and remembers it. If only remembering fails, carrying on is still fine. */
  async function advance() {
    if (isLast) return finish();
    const next = SETUP_STEPS[index + 1];
    if (isOptionalStep(step)) await saveSetupProgress(next).catch(problem => console.error("Could not save setup progress:", problem));
    goTo(next);
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (problem) {
      setError(errorText(problem));
    } finally {
      setBusy(false);
    }
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const problem = problemWith(step);
    if (problem) { setError(problem); return; }
    void run(async () => {
      if (step === "city" && !await createProfile()) return;
      if (step === "sound") await updateProfile({ instruments: form.instruments, genres: form.genres });
      if (step === "about") await updateProfile({ looking_for: form.looking_for.trim(), clip_url: form.clip_url.trim() || null });
      await advance();
    });
  }

  async function signOut() {
    await run(async () => {
      const { error: problem } = await supabase.auth.signOut();
      if (problem) throw new Error(problem.message);
      router.replace("/login");
    });
  }

  const usernameIssue = form.username ? usernameProblem(form.username) : null;
  const usernameBad = Boolean(usernameIssue) || usernameStatus === "taken";
  const usernameNote = usernameIssue
    ?? (usernameStatus === "taken" ? `@${form.username} is taken.`
      : usernameStatus === "available" ? `@${form.username} is available.`
      : usernameStatus === "error" ? "Couldn't check that username right now. You can still try it."
      : usernameStatus === "checking" ? "Checking..."
      : "Letters, numbers, periods and underscores.");

  // The settings steps bring their own styles.
  const hasFields = step !== "privacy" && step !== "display" && step !== "people";

  return (
    <section className="welcome-page">
      <div className="welcome-progress" role="progressbar" aria-label="Account setup" aria-valuemin={1} aria-valuemax={SETUP_STEPS.length} aria-valuenow={index + 1} aria-valuetext={`Step ${index + 1} of ${SETUP_STEPS.length}`}>
        {SETUP_STEPS.map((name, position) => <span key={name} className={position <= index ? "is-done" : undefined} />)}
      </div>
      <div className="panel welcome-card">
        <span className="eyebrow">Step {index + 1} of {SETUP_STEPS.length}</span>
        <h1 ref={heading} tabIndex={-1}>{COPY[step].title}</h1>
        <p className="welcome-description">{COPY[step].description}</p>

        <form className={hasFields ? "profile-form" : undefined} onSubmit={submit}>
          <div className="welcome-step">
            {step === "account" && (
              <>
                <div className="field">
                  <label htmlFor="welcome-username">Username</label>
                  <div className="username-input"><span aria-hidden="true">@</span><input id="welcome-username" required minLength={3} maxLength={USERNAME_MAX} autoComplete="username" autoCapitalize="none" spellCheck={false} aria-invalid={usernameBad || undefined} aria-describedby="welcome-username-hint" value={form.username} onChange={event => change({ username: cleanUsername(event.target.value) })} placeholder="your_username" /></div>
                  <small id="welcome-username-hint" className={usernameBad ? "field-error" : undefined} role="status">{usernameNote}</small>
                </div>
                <div className="field">
                  <label htmlFor="welcome-name">Name <span className="optional-label">Optional</span></label>
                  <input id="welcome-name" maxLength={60} autoComplete="name" value={form.name} onChange={event => change({ name: event.target.value })} placeholder="Your real name" />
                </div>
                <label className="consent-label"><input type="checkbox" checked={form.show_name} onChange={event => change({ show_name: event.target.checked })} /><span>Show my name on my profile</span></label>
                <label className="consent-label"><input type="checkbox" required checked={form.is_adult} onChange={event => change({ is_adult: event.target.checked })} /><span>I confirm I am 18 or older.</span></label>
              </>
            )}

            {step === "city" && (
              <>
                <div className="field">
                  <label htmlFor="welcome-area">City, region, or country</label>
                  <LocationInput id="welcome-area" value={form.area} onChange={area => change({ area, latitude: null, longitude: null })} onSelect={place => change({ area: place.label, latitude: place.latitude, longitude: place.longitude })} invalid={Boolean(error) && form.latitude === null} describedBy="welcome-area-hint" />
                  <small id="welcome-area-hint">{form.latitude !== null ? "Looks good." : "Start typing, then pick your city from the list."}</small>
                </div>
                <label className="consent-label"><input type="checkbox" checked={form.show_on_map} onChange={event => change({ show_on_map: event.target.checked })} aria-describedby="welcome-map-hint" /><span>Show my city on the map</span></label>
                <small id="welcome-map-hint">Puts a pin on your city in Discover. Only your city shows, never your address.</small>
              </>
            )}

            {step === "photo" && (
              <PhotoStep
                userId={user.id}
                name={form.username}
                url={form.avatar_url}
                onChange={async avatar_url => {
                  await updateProfile({ avatar_url });
                  change({ avatar_url });
                  announceProfile(avatar_url);
                }}
              />
            )}

            {step === "sound" && (
              <>
                <TagPicker legend="Instruments" kind="instrument" hint="Check everything you play, or type to find more." options={COMMON_INSTRUMENTS} selected={form.instruments} onChange={instruments => change({ instruments })} addPlaceholder="Another instrument, e.g. cello" />
                <TagPicker legend="Genres" kind="genre" hint="Check the genres you love, or type to find more." options={COMMON_GENRES} selected={form.genres} onChange={genres => change({ genres })} addPlaceholder="Another genre, e.g. shoegaze" />
              </>
            )}

            {step === "about" && (
              <>
                <label>Who are you hoping to find?<textarea maxLength={500} rows={4} value={form.looking_for} onChange={event => change({ looking_for: event.target.value })} placeholder="A bassist for a new project? Someone to trade demos with? Tell us..." /><small>{form.looking_for.length}/500</small></label>
                <label>Link to something you&apos;ve made <span className="optional-label">Optional</span><input type="url" pattern="https://.*" title="Use a link that starts with https://" value={form.clip_url} onChange={event => change({ clip_url: event.target.value })} placeholder="https://..." /><small>Share a song, video, or demo. Use a public https link.</small></label>
              </>
            )}

            {step === "privacy" && <PrivacySettings user={user} inSetup />}
            {step === "display" && <DisplayOptions />}
            {step === "people" && <PeopleStep area={form.area} />}
          </div>

          {error && <p className="error-state" role="alert">{error}</p>}
          <div className="welcome-actions">
            {canGoBack && <button type="button" className="button button-ghost" disabled={busy} onClick={() => goTo(SETUP_STEPS[index - 1])}>Back</button>}
            <span className="welcome-actions-gap" />
            {isOptionalStep(step) && !isLast && <button type="button" className="button button-ghost" disabled={busy} onClick={() => void run(advance)}>Skip</button>}
            <button className="button button-primary" disabled={busy}>{busy ? "Please wait..." : isLast ? "Finish" : "Next"}</button>
          </div>
        </form>
      </div>
      <p className="welcome-signout">Signed in as {user.email}. <button type="button" className="auth-inline-link" disabled={busy} onClick={() => void signOut()}>Sign out</button></p>
    </section>
  );
}
