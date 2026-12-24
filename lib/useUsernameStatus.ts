"use client";

import { useEffect, useState } from "react";
import { isReservedUsername, usernameProblem } from "./profiles";
import { supabase } from "./supabase";

export type UsernameStatus = "idle" | "checking" | "available" | "taken" | "error";

/** Whether a new username is free, checked shortly after typing stops. */
export function useUsernameStatus(userId: string | undefined, username: string, savedUsername = ""): UsernameStatus {
  const [result, setResult] = useState<{ username: string; status: UsernameStatus }>({ username: "", status: "idle" });
  const toCheck = userId && username && username !== savedUsername && !usernameProblem(username) ? username : "";

  useEffect(() => {
    if (!toCheck || !userId) return;
    let stale = false;
    const timer = setTimeout(async () => {
      const finish = (status: UsernameStatus) => { if (!stale) setResult({ username: toCheck, status }); };
      if (isReservedUsername(toCheck)) { finish("taken"); return; }
      finish("checking");
      // Also counts usernames someone gave up in the last 14 days, which are held for them.
      const held = await supabase.rpc("username_available", { handle: toCheck });
      if (stale) return;
      if (!held.error && typeof held.data === "boolean") { finish(held.data ? "available" : "taken"); return; }
      const { data, error } = await supabase.from("profiles").select("id").eq("username", toCheck).neq("id", userId).limit(1);
      finish(error ? "error" : data.length ? "taken" : "available");
    }, 350);
    return () => { stale = true; clearTimeout(timer); };
  }, [toCheck, userId]);

  return toCheck && result.username === toCheck ? result.status : "idle";
}
