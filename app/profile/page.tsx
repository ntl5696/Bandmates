"use client";
import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { useUser } from "../../lib/useUser";
import SignIn from "../SignIn";

const blank = { name: "", area: "", instruments: "", genres: "", looking_for: "", clip_url: "", is_adult: false };
const list = (s: string) => s.split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
const fields = [
  ["name", "Name"], ["area", "Neighborhood"], ["instruments", "Instruments, separated by commas"],
  ["genres", "Genres, separated by commas"], ["looking_for", "What are you looking for?"],
  ["clip_url", "Link to a clip (https://)"],
] as const;

export default function ProfilePage() {
  const user = useUser();
  const [form, setForm] = useState(blank);
  const [ready, setReady] = useState(false);
  const [note, setNote] = useState("");
  const id = user?.id;

  useEffect(() => {
    if (!id) return;
    supabase.from("profiles").select("*").eq("id", id).maybeSingle().then(({ data, error }) => {
      if (error) return setNote(error.message);
      if (data) setForm({ ...data, instruments: data.instruments.join(", "),
        genres: data.genres.join(", "), clip_url: data.clip_url ?? "" });
      setReady(true);
    });
  }, [id]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const { error } = await supabase.from("profiles").upsert({
      ...form, id, instruments: list(form.instruments), genres: list(form.genres),
      clip_url: form.clip_url.trim() || null, updated_at: new Date().toISOString(),
    });
    setNote(error ? error.message : "Profile saved.");
  }

  if (user === null) return <SignIn />;
  if (!ready) return <p>{note || "Loading your profile…"}</p>;
  return (
    <form onSubmit={save}>
      <h1>My profile</h1>
      {fields.map(([key, label]) => (
        <label key={key}>{label}
          <input required={key === "name" || key === "area"} value={form[key]}
            onChange={e => setForm({ ...form, [key]: e.target.value })} />
        </label>
      ))}
      <label><input type="checkbox" required checked={form.is_adult}
        onChange={e => setForm({ ...form, is_adult: e.target.checked })} /> I am 18 or older</label>
      <button>Save profile</button>
      <p role="status">{note}</p>
    </form>
  );
}
