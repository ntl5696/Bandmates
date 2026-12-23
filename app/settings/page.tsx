"use client";

import Link from "next/link";
import Icon, { type IconName } from "../Icon";
import { usePreferences } from "../PreferencesProvider";
import { useUser } from "../../lib/useUser";
import AccountSettings from "./AccountSettings";
import PrivacySettings from "./PrivacySettings";

const SECTIONS: { href: string; label: string; icon: IconName }[] = [
  { href: "/profile", label: "Edit profile", icon: "user" },
  { href: "#account", label: "Account", icon: "shield" },
  { href: "#privacy", label: "Privacy", icon: "lock" },
  { href: "#display", label: "Display and accessibility", icon: "palette" },
];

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

export default function SettingsPage() {
  const { preferences, updatePreferences, resetPreferences, storageError } = usePreferences();
  const user = useUser();

  return (
    <section className="settings-page">
      <div className="page-heading">
        <div>
          <h1>Settings</h1>
          <p>Your account, your privacy, and how Bandmates looks.</p>
        </div>
      </div>

      <div className={user ? "settings-layout" : "settings-layout settings-layout-single"}>
      {user && <nav className="settings-nav" aria-label="Settings sections">
        <ul>
          {SECTIONS.map(section => (
            <li key={section.href}>
              <Link href={section.href}><Icon name={section.icon} size={18} /> {section.label}</Link>
            </li>
          ))}
        </ul>
      </nav>}

      <div className="settings-sections">
      {user === null && (
        <p className="settings-panel settings-signin">
          <Icon name="info" size={18} /> <span><Link href="/login">Sign in</Link> to change your email, password and privacy settings.</span>
        </p>
      )}
      {user && <AccountSettings user={user} />}
      {user && <PrivacySettings user={user} />}

      <div className="settings-panel settings-section" id="display">
        <div className="settings-section-heading">
          <span className="settings-section-icon" aria-hidden="true"><Icon name="palette" size={20} /></span>
          <div><h2>Display and accessibility</h2><p>Changes save on this device.</p></div>
        </div>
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

        {storageError && <p className="settings-error" role="alert">Your preferences apply now, but couldn&apos;t be saved on this device: {storageError}</p>}
        {!storageError && <p className="settings-status" role="status" aria-live="polite">Preferences are saved automatically on this device.</p>}
        <button className="button button-outline reset-preferences" onClick={resetPreferences}>Reset to defaults</button>
      </div>
      </div>
      </div>
      <p className="settings-keyboard-tip">Keyboard tip: use Tab to move through controls and Enter or Space to select.</p>
    </section>
  );
}
