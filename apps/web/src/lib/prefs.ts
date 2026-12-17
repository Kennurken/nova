import { isLocale, type Locale } from "@nova/i18n";
import { palettes, type Theme } from "@nova/ui-tokens";

/** localStorage keys. The inline script in index.html reads the same keys before first paint. */
export const THEME_KEY = "nova.theme";
export const LOCALE_KEY = "nova.locale";

export const THEME_PREFERENCES = ["system", "light", "dark"] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

const isThemePreference = (value: unknown): value is ThemePreference =>
  typeof value === "string" && (THEME_PREFERENCES as readonly string[]).includes(value);

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Private mode or blocked storage: the choice lasts for this page view only.
  }
}

export function readTheme(): ThemePreference {
  const saved = read(THEME_KEY);
  return isThemePreference(saved) ? saved : "system";
}

/** Saves the choice and applies it to `<html>`. "system" leaves it to the CSS media query. */
export function applyTheme(theme: ThemePreference): void {
  const root = document.documentElement;
  if (theme === "system") {
    delete root.dataset.theme;
    write(THEME_KEY, null);
  } else {
    root.dataset.theme = theme;
    write(THEME_KEY, theme);
  }
}

/** Saved language, else the first supported browser language, else Russian. */
export function readLocale(languages: readonly string[] = navigator.languages ?? []): Locale {
  const saved = read(LOCALE_KEY);
  if (isLocale(saved)) return saved;
  for (const tag of languages) {
    const base = tag.toLowerCase().split("-")[0];
    if (isLocale(base)) return base;
  }
  return "ru";
}

export function applyLocale(locale: Locale): void {
  document.documentElement.lang = locale;
  write(LOCALE_KEY, locale);
}

/** The journal a person last opened (FE5, A20), per account on this device. */
export interface LastJournal {
  group: string;
  subject: string;
  term?: string;
}

const journalKey = (accountId: string) => `nova.journal.${accountId}`;

export function readLastJournal(accountId: string): LastJournal | null {
  const raw = read(journalKey(accountId));
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return null;
    const { group, subject, term } = value as Record<string, unknown>;
    if (typeof group !== "string" || typeof subject !== "string" || !group || !subject) {
      return null;
    }
    return typeof term === "string" && term ? { group, subject, term } : { group, subject };
  } catch {
    return null;
  }
}

export function writeLastJournal(accountId: string, journal: LastJournal): void {
  write(journalKey(accountId), JSON.stringify(journal));
}

/** True when Nova runs from the home screen, in its own window without an address bar. */
export function isStandalone(): boolean {
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return iosStandalone || window.matchMedia?.("(display-mode: standalone)").matches === true;
}

/**
 * Colour of the browser chrome (`theme-color`). In a tab it blends with the page
 * background; installed on a phone it paints the status bar, which sits over the
 * dark top bar and the iOS status strip, so it takes the rail colour there.
 * index.html repeats this rule before first paint.
 */
export function chromeColor(theme: Theme, standalone: boolean): string {
  return standalone ? palettes[theme].rail : palettes[theme].paper;
}
