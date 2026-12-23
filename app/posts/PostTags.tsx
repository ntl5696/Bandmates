"use client";

import { useEffect, useState } from "react";
import TagPicker from "../TagPicker";
import { isKnownMusicTerm } from "../../lib/music-terms";
import { MAX_TAGS } from "../../lib/posts";
import { supabase } from "../../lib/supabase";

const INSTRUMENTS = ["vocals", "guitar", "bass", "drums", "keys", "piano", "production"];
const GENRES = ["rock", "indie", "pop", "jazz", "hip hop", "electronic", "folk", "metal"];

/** Splits a post's saved tags back into instruments and genres, for editing. */
export function splitTags(tags: string[]) {
  const instruments = tags.filter(tag => isKnownMusicTerm(tag, "instrument"));
  return { instruments, genres: tags.filter(tag => !instruments.includes(tag)) };
}

type PostTagsProps = {
  me: string;
  instruments: string[];
  genres: string[];
  onInstruments: (tags: string[]) => void;
  onGenres: (tags: string[]) => void;
};

/** The instrument and genre pickers for a post. At least one tag keeps Bandmates about music. */
export default function PostTags({ me, instruments, genres, onInstruments, onGenres }: PostTagsProps) {
  const [mine, setMine] = useState<{ instruments: string[]; genres: string[] }>({ instruments: [], genres: [] });

  // Your own instruments and genres come first in the lists.
  useEffect(() => {
    let stale = false;
    supabase.from("profiles").select("instruments, genres").eq("id", me).maybeSingle().then(({ data }) => {
      if (!stale && data) setMine({ instruments: data.instruments ?? [], genres: data.genres ?? [] });
    });
    return () => { stale = true; };
  }, [me]);

  const total = instruments.length + genres.length;
  return (
    <div className="composer-tags">
      <p className="composer-tags-title">What&apos;s it about? <small>Pick at least one instrument or genre. This keeps Bandmates about music.</small></p>
      <TagPicker legend="Instruments" kind="instrument" hint="Pick what's played, or type to find more." options={[...new Set([...mine.instruments, ...INSTRUMENTS])]} selected={instruments} onChange={onInstruments} addPlaceholder="Another instrument, e.g. cello" />
      <TagPicker legend="Genres" kind="genre" hint="Pick a genre, or type to find more." options={[...new Set([...mine.genres, ...GENRES])]} selected={genres} onChange={onGenres} addPlaceholder="Another genre, e.g. shoegaze" />
      {total > MAX_TAGS && <p className="field-error" role="alert">Posts can have up to {MAX_TAGS} tags. Uncheck a few.</p>}
    </div>
  );
}
