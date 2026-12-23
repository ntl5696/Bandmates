"use client";

import { useId, useState } from "react";
import { blockedLanguageMessage, containsBlockedLanguage } from "../lib/moderation";
import { resolveMusicTerm, suggestMusicTerms, type MusicTermKind } from "../lib/music-terms";

type TagPickerProps = {
  legend: string;
  hint: string;
  kind: MusicTermKind;
  options: string[];
  selected: string[];
  onChange: (selected: string[]) => void;
  addPlaceholder: string;
};

const display = (value: string) => value.replace(/\b\w/g, letter => letter.toUpperCase());

export default function TagPicker({ legend, hint, kind, options, selected, onChange, addPlaceholder }: TagPickerProps) {
  const [draft, setDraft] = useState("");
  const [custom, setCustom] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [didYouMean, setDidYouMean] = useState("");
  const messageId = useId();

  // Presets, then anything already saved or added that isn't a preset.
  const all = [...new Set([...options, ...selected, ...custom])];
  const suggestions = suggestMusicTerms(draft, kind).filter(term => !selected.includes(term));

  function toggle(value: string) {
    onChange(selected.includes(value) ? selected.filter(item => item !== value) : [...selected, value]);
  }

  function addTerm(term: string) {
    if (!all.includes(term)) setCustom([...custom, term]);
    if (!selected.includes(term)) onChange([...selected, term]);
    setDraft("");
    setError("");
    setDidYouMean("");
  }

  function add() {
    if (!draft.trim()) return;
    if (containsBlockedLanguage(draft)) {
      setError(blockedLanguageMessage);
      setDidYouMean("");
      return;
    }
    const { match, suggestion } = resolveMusicTerm(draft, kind);
    if (match) return addTerm(match);
    setDidYouMean(suggestion ?? "");
    setError(suggestion
      ? `We don't recognize "${draft.trim()}".`
      : `"${draft.trim()}" isn't on our list of ${kind}s. Try picking one of the suggestions as you type.`);
  }

  const showSuggestions = !error && suggestions.length > 0;

  return (
    <fieldset className="tag-picker">
      <legend>{legend}</legend>
      <div className="tag-options">
        {all.map(value => (
          <label key={value} className={selected.includes(value) ? "tag-option is-checked" : "tag-option"}>
            <input type="checkbox" checked={selected.includes(value)} onChange={() => toggle(value)} />
            <span>{display(value)}</span>
          </label>
        ))}
      </div>
      <div className="tag-add">
        <input
          value={draft}
          maxLength={40}
          onChange={event => { setDraft(event.target.value); setError(""); setDidYouMean(""); }}
          onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); add(); } }}
          placeholder={addPlaceholder}
          aria-label={`Add another ${kind}`}
          aria-invalid={error ? true : undefined}
          aria-describedby={messageId}
          autoComplete="off"
        />
        <button type="button" className="button" onClick={add} disabled={!draft.trim()}>+ Add</button>
      </div>
      <div id={messageId}>
        {showSuggestions && (
          <div className="tag-suggestions" aria-label={`Matching ${kind}s`} role="group">
            {suggestions.map(term => (
              <button type="button" className="chip chip-sm" key={term} onClick={() => addTerm(term)}>+ {display(term)}</button>
            ))}
          </div>
        )}
        {error ? (
          <p className="field-error" role="alert">
            {error}{" "}
            {didYouMean && <button type="button" className="auth-inline-link" onClick={() => addTerm(didYouMean)}>Did you mean {display(didYouMean)}?</button>}
          </p>
        ) : !showSuggestions && <small>{hint}</small>}
      </div>
    </fieldset>
  );
}
