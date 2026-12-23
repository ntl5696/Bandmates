"use client";

import { createContext, useContext, useEffect, useSyncExternalStore } from "react";
import type { ReactNode } from "react";

export type Preferences = {
  theme: "system" | "light" | "dark";
  accent: "ember" | "violet" | "ocean" | "teal" | "monochrome";
  highContrast: boolean;
  largeText: boolean;
  reducedMotion: boolean;
};

type PreferenceContextValue = {
  preferences: Preferences;
  updatePreferences: (changes: Partial<Preferences>) => void;
  resetPreferences: () => void;
  storageError: string;
};

const defaults: Preferences = {
  theme: "system",
  accent: "ember",
  highContrast: false,
  largeText: false,
  reducedMotion: false,
};

const themes = ["system", "light", "dark"] as const;
const accents = ["ember", "violet", "ocean", "teal", "monochrome"] as const;
const storageKey = "bandmates-preferences";
const listeners = new Set<() => void>();
let currentPreferences: Preferences | null = null;
let storageError = "";

const PreferenceContext = createContext<PreferenceContextValue | null>(null);

function isOption<T extends string>(value: unknown, options: readonly T[]): value is T {
  return typeof value === "string" && options.includes(value as T);
}

function parsePreferences(value: unknown): Preferences {
  if (!value || typeof value !== "object") return defaults;
  const saved = value as Record<string, unknown>;

  return {
    theme: isOption(saved.theme, themes) ? saved.theme : defaults.theme,
    accent: isOption(saved.accent, accents) ? saved.accent : defaults.accent,
    highContrast: typeof saved.highContrast === "boolean" ? saved.highContrast : defaults.highContrast,
    largeText: typeof saved.largeText === "boolean" ? saved.largeText : defaults.largeText,
    reducedMotion: typeof saved.reducedMotion === "boolean" ? saved.reducedMotion : defaults.reducedMotion,
  };
}

function getPreferencesSnapshot() {
  if (typeof window === "undefined") return defaults;
  if (currentPreferences) return currentPreferences;

  try {
    const saved = window.localStorage.getItem(storageKey);
    currentPreferences = saved ? parsePreferences(JSON.parse(saved)) : defaults;
    storageError = "";
  } catch (error) {
    storageError = error instanceof Error ? error.message : "Could not read saved preferences.";
    console.error("Could not read saved preferences:", storageError);
    currentPreferences = defaults;
  }
  return currentPreferences;
}

function getStorageErrorSnapshot() {
  return storageError;
}

function notify() {
  listeners.forEach(listener => listener());
}

function handleStorage(event: StorageEvent) {
  if (event.key !== storageKey && event.key !== null) return;
  currentPreferences = null;
  notify();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (typeof window !== "undefined") window.addEventListener("storage", handleStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") window.removeEventListener("storage", handleStorage);
  };
}

function savePreferences(next: Preferences) {
  currentPreferences = next;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(next));
    storageError = "";
  } catch (error) {
    storageError = error instanceof Error ? error.message : "Could not save preferences on this device.";
    console.error("Could not save preferences:", storageError);
  }
  notify();
}

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const preferences = useSyncExternalStore(subscribe, getPreferencesSnapshot, () => defaults);
  const currentStorageError = useSyncExternalStore(subscribe, getStorageErrorSnapshot, () => "");

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = preferences.theme;
    root.dataset.accent = preferences.accent;
    root.dataset.contrast = preferences.highContrast ? "high" : "normal";
    root.dataset.textSize = preferences.largeText ? "large" : "normal";
    root.dataset.motion = preferences.reducedMotion ? "reduced" : "normal";
    root.style.colorScheme = preferences.theme === "system" ? "light dark" : preferences.theme;
  }, [preferences]);

  function updatePreferences(changes: Partial<Preferences>) {
    savePreferences({ ...getPreferencesSnapshot(), ...changes });
  }

  function resetPreferences() {
    savePreferences(defaults);
  }

  return (
    <PreferenceContext.Provider value={{
      preferences,
      updatePreferences,
      resetPreferences,
      storageError: currentStorageError,
    }}>
      {children}
    </PreferenceContext.Provider>
  );
}

export function usePreferences() {
  const context = useContext(PreferenceContext);
  if (!context) throw new Error("usePreferences must be used within PreferencesProvider.");
  return context;
}
