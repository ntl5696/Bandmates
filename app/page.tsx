"use client";
import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { useUser } from "../lib/useUser";
import SignIn from "./SignIn";

type Profile = { id: string; name: string; area: string; instruments: string[];
  genres: string[]; looking_for: string; clip_url: string | null };

export default function Home() {
  const user = useUser();
  const [instrument, setInstrument] = useState("");
  const [people, setPeople] = useState<Profile[]>([]);
  const [status, setStatus] = useState("Loading musicians…");

  useEffect(() => {
    if (!user) return;
    let stale = false;
    let q = supabase.from("profiles").select("*").neq("id", user.id)
      .order("updated_at", { ascending: false }).limit(50);
    const wanted = instrument.trim().toLowerCase();
    if (wanted) q = q.contains("instruments", [wanted]);
    q.then(({ data, error }) => {
      if (stale) return;
      setPeople(data ?? []);
      setStatus(error ? error.message : data?.length ? "" : "No one yet. Try another instrument or invite a friend.");
    });
    return () => { stale = true; };
  }, [user, instrument]);

  return (
    <>
      <h1>Find people to play with in Houston</h1>
      {user === null && <SignIn />}
      {user && (
        <>
          <label>Instrument<input placeholder="drums" value={instrument} onChange={e => setInstrument(e.target.value)} /></label>
          <p role="status">{status}</p>
          {people.map(p => (
            <article key={p.id}>
              <h2>{p.name}</h2>
              <p>Plays {p.instruments.join(", ")} in {p.area}. Into {p.genres.join(", ")}.</p>
              <p>{p.looking_for}</p>
              {p.clip_url && <a href={p.clip_url} target="_blank" rel="noopener noreferrer">Listen to {p.name}</a>}
            </article>
          ))}
        </>
      )}
    </>
  );
}
