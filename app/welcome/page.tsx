"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import Icon from "../Icon";
import { pendingSetupStep, type SetupStep } from "../../lib/onboarding";
import type { Profile } from "../../lib/profiles";
import { supabase } from "../../lib/supabase";
import { useUser } from "../../lib/useUser";
import SetupWizard from "./SetupWizard";

type Start = { user: User; step: SetupStep; profile: Profile | null };

/** Where new members set up their profile and settings, one step at a time, like Instagram. */
export default function WelcomePage() {
  const user = useUser();
  const router = useRouter();
  const [start, setStart] = useState<Start | null>(null);
  const [failure, setFailure] = useState<{ userId: string; message: string } | null>(null);
  const [attempt, setAttempt] = useState(0);

  // Only once per person: saving each step also updates `user`, which shouldn't start setup over.
  const started = Boolean(user && start?.user.id === user.id);
  useEffect(() => {
    if (!user || started) return;
    let stale = false;
    (async () => {
      const step = await pendingSetupStep(user);
      if (stale) return;
      if (!step) { router.replace("/discover"); return; }
      const { data, error } = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle();
      if (error) throw new Error(error.message);
      if (!stale) setStart({ user, step, profile: data as Profile | null });
    })().catch(error => {
      if (!stale) setFailure({ userId: user.id, message: error instanceof Error ? error.message : "Please try again." });
    });
    return () => { stale = true; };
  }, [user, started, router, attempt]);

  // Next.js keeps pages you've left in memory, hidden, but does run these clean-ups. So the
  // menu comes back, and returning to setup loads what's saved instead of old answers.
  const userId = user?.id;
  useLayoutEffect(() => {
    if (!userId) return;
    document.body.dataset.setup = "true";
    return () => { delete document.body.dataset.setup; };
  }, [userId]);
  useEffect(() => () => setStart(null), [userId]);

  if (user === null) {
    return <section className="gated-state"><h1>Join the <span>band.</span></h1><p>Sign in or create an account to set up your profile.</p><Link className="button button-primary" href="/login">Continue <Icon name="arrow-right" /></Link></section>;
  }
  if (user && start && started) return <SetupWizard key={user.id} user={user} firstStep={start.step} profile={start.profile} />;
  if (user && failure?.userId === user.id) {
    return (
      <section className="welcome-page">
        <p className="error-state" role="alert">Couldn&apos;t start setting up your account: {failure.message}</p>
        <button type="button" className="button button-primary" onClick={() => { setFailure(null); setAttempt(attempt + 1); }}>Try again</button>
      </section>
    );
  }
  return <p className="page-loading" role="status">Getting things ready...</p>;
}
