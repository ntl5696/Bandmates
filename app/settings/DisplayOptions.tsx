"use client";

import { usePreferences } from "../PreferencesProvider";

const themeChoices = [
  { value: "system", label: "System", description: "Follow your device setting." },
  { value: "light", label: "Light", description: "Bright, easy-to-read surfaces." },
  { value: "dark", label: "Dark", description: "A softer view in low light." },
] as const;

const accentChoices = [
  { value: "ember", label: "Ember", colors: ["#d9462e", "#f08a3c"] },
  { value: "violet", label: "Violet", colors: ["#7c3aed", "#c026d3"] },
  { value: "ocean", label: "Ocean", colors: ["#2563eb", "#06b6d4"] },
  { value: "teal", label: "Teal", colors: ["#0f766e", "#10b981"] },
  { value: "monochrome", label: "Monochrome", colors: ["#52525b", "#27272a"] },
] as const;

/** Color mode, color theme and accessibility. Used in Settings and when setting up a new account. */
export default function DisplayOptions() {
  const { preferences, updatePreferences } = usePreferences();

  return (
    <>
      <fieldset className="settings-group">
        <legend>Color mode</legend>
        <p className="settings-help">Choose a light or dark interface, or follow your device&apos;s setting.</p>
        <div className="settings-choice-grid">
          {themeChoices.map(choice => (
            <label className="settings-choice" key={choice.value}>
              <input
                type="radio"
                name="theme"
                value={choice.value}
                checked={preferences.theme === choice.value}
                onChange={() => updatePreferences({ theme: choice.value })}
              />
              <span><strong>{choice.label}</strong><small>{choice.description}</small></span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="settings-group">
        <legend>Color theme</legend>
        <p className="settings-help">Pick the color family used for buttons, links, and profile colors.</p>
        <div className="accent-choice-grid">
          {accentChoices.map(choice => (
            <label className="accent-choice" key={choice.value}>
              <input
                type="radio"
                name="accent"
                value={choice.value}
                checked={preferences.accent === choice.value}
                onChange={() => updatePreferences({ accent: choice.value })}
              />
              <span className="accent-swatch" style={{ background: `linear-gradient(135deg, ${choice.colors[0]}, ${choice.colors[1]})` }} aria-hidden="true" />
              <span>{choice.label}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="settings-group accessibility-group">
        <legend>Accessibility</legend>
        <p className="settings-help">Adjust the interface to make it more comfortable to use.</p>
        <label className="settings-toggle">
          <input type="checkbox" checked={preferences.largeText} onChange={event => updatePreferences({ largeText: event.target.checked })} />
          <span><strong>Larger text</strong><small>Increase text size throughout the app.</small></span>
        </label>
        <label className="settings-toggle">
          <input type="checkbox" checked={preferences.highContrast} onChange={event => updatePreferences({ highContrast: event.target.checked })} />
          <span><strong>Higher contrast</strong><small>Strengthen text, borders, and focus indicators.</small></span>
        </label>
        <label className="settings-toggle">
          <input type="checkbox" checked={preferences.reducedMotion} onChange={event => updatePreferences({ reducedMotion: event.target.checked })} />
          <span><strong>Reduce motion</strong><small>Minimize animation and smooth scrolling.</small></span>
        </label>
      </fieldset>
    </>
  );
}
