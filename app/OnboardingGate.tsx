"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { pendingSetupStep } from "../lib/onboarding";
import { useUser } from "../lib/useUser";

// Setup itself, and choosing a new password from a reset email.
const OPEN_PATHS = ["/welcome", "/update-password"];

/** Sends signed-in members who haven't finished setting up their account to /welcome. */
export default function OnboardingGate() {
  const user = useUser();
  const pathname = usePathname();
  const router = useRouter();
  // Once someone is known to be finished, there's no need to look again this visit.
  const finished = useRef("");

  useEffect(() => {
    if (!user || finished.current === user.id || OPEN_PATHS.includes(pathname)) return;
    let stale = false;
    pendingSetupStep(user).then(step => {
      if (stale) return;
      if (step) router.replace("/welcome");
      else finished.current = user.id;
    }, error => {
      // Don't lock people out of the site because one check failed.
      console.error("Could not check whether setup is finished:", error);
    });
    return () => { stale = true; };
  }, [user, pathname, router]);

  return null;
}
