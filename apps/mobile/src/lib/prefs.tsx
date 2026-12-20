/** Language and theme: chosen on this phone, kept between starts, applied everywhere at once. */
import { isLocale, translate, type Locale, type MessageKey, type MessageParams } from "@nova/i18n";
import { gradients, palettes, type Gradients, type Palette, type Theme } from "@nova/ui-tokens";
import { getLocales } from "expo-localization";
import * as SecureStore from "expo-secure-store";
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { useColorScheme } from "react-native";

export const THEME_PREFERENCES = ["system", "light", "dark"] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

const THEME_KEY = "nova.theme";
const LOCALE_KEY = "nova.locale";

function savedLocale(): Locale {
  const saved = SecureStore.getItem(LOCALE_KEY);
  if (isLocale(saved)) return saved;
  const device = getLocales()[0]?.languageCode;
  return isLocale(device) ? device : "ru";
}

function savedTheme(): ThemePreference {
  const saved = SecureStore.getItem(THEME_KEY);
  return THEME_PREFERENCES.find((p) => p === saved) ?? "system";
}

/** Read by the API client outside React (`Accept-Language`). */
let currentLocale: Locale = "ru";
export const getLocale = () => currentLocale;

export type Translate = (key: MessageKey, params?: MessageParams) => string;

interface Prefs {
  locale: Locale;
  setLocale(locale: Locale): void;
  t: Translate;
  preference: ThemePreference;
  setPreference(preference: ThemePreference): void;
  theme: Theme;
  color: Palette;
  gradient: Gradients;
}

const Context = createContext<Prefs | null>(null);

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState(savedLocale);
  const [preference, setPreference] = useState(savedTheme);
  const system = useColorScheme();
  const theme: Theme =
    preference === "system" ? (system === "dark" ? "dark" : "light") : preference;
  currentLocale = locale;

  const value = useMemo<Prefs>(
    () => ({
      locale,
      setLocale: (next) => {
        SecureStore.setItem(LOCALE_KEY, next);
        setLocale(next);
      },
      t: (key, params) => translate(locale, key, params),
      preference,
      setPreference: (next) => {
        SecureStore.setItem(THEME_KEY, next);
        setPreference(next);
      },
      theme,
      color: palettes[theme],
      gradient: gradients[theme],
    }),
    [locale, preference, theme],
  );
  return <Context value={value}>{children}</Context>;
}

export function usePrefs(): Prefs {
  const prefs = useContext(Context);
  if (!prefs) throw new Error("usePrefs outside PrefsProvider");
  return prefs;
}
