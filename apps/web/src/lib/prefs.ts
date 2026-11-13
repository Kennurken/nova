import { isLocale, type Locale } from "@zofu/i18n";

/** localStorage keys. The inline script in index.html reads the same keys before first paint. */
export const THEME_KEY = "zofu.theme";
export const LOCALE_KEY = "zofu.locale";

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
