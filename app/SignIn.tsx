"use client";
import { useState } from "react";
import { supabase } from "../lib/supabase";

export default function SignIn() {
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  async function send(e: React.FormEvent) {
    e.preventDefault();
    const { error } = await supabase.auth.signInWithOtp({ email });
    setNote(error ? error.message : "Check your email for the sign-in link.");
  }
  return (
    <form onSubmit={send}>
      <h2>Sign in to meet musicians</h2>
      <label>Email<input type="email" required value={email} onChange={e => setEmail(e.target.value)} /></label>
      <button>Email me a link</button>
      <p role="status">{note}</p>
    </form>
  );
}
