"use client";

import Link from "next/link";
import Icon, { type IconName } from "../Icon";
import { usePreferences } from "../PreferencesProvider";
import { START_TOUR_EVENT } from "../../lib/onboarding";
import { useUser } from "../../lib/useUser";
import AccountSettings from "./AccountSettings";
import DisplayOptions from "./DisplayOptions";
import PrivacySettings from "./PrivacySettings";
import SecuritySettings from "./SecuritySettings";

const SECTIONS: { href: string; label: string; icon: IconName }[] = [
  { href: "/profile", label: "Edit profile", icon: "edit" },
  { href: "#account", label: "Account", icon: "user" },
  { href: "#security", label: "Security", icon: "shield" },
  { href: "#privacy", label: "Privacy", icon: "lock" },
  { href: "#display", label: "Display and accessibility", icon: "palette" },
];

export default function SettingsPage() {
  const { resetPreferences, storageError } = usePreferences();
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
      {user && <SecuritySettings key={user.id} user={user} />}
      {user && <PrivacySettings user={user} />}

      <div className="settings-panel settings-section" id="display">
        <div className="settings-section-heading">
          <span className="settings-section-icon" aria-hidden="true"><Icon name="palette" size={20} /></span>
          <div><h2>Display and accessibility</h2><p>Changes save on this device.</p></div>
        </div>
        <DisplayOptions />

        {storageError && <p className="settings-error" role="alert">Your preferences apply now, but couldn&apos;t be saved on this device: {storageError}</p>}
        {!storageError && <p className="settings-status" role="status" aria-live="polite">Preferences are saved automatically on this device.</p>}
        <button className="button button-outline reset-preferences" onClick={resetPreferences}>Reset to defaults</button>
      </div>
      </div>
      </div>
      {user && <p className="settings-keyboard-tip">New here, or need a refresher? <button type="button" className="auth-inline-link" onClick={() => window.dispatchEvent(new Event(START_TOUR_EVENT))}>Take the tour</button></p>}
      <p className="settings-keyboard-tip">Keyboard tip: use Tab to move through controls and Enter or Space to select.</p>
    </section>
  );
}
