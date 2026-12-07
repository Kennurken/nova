import { LOCALES, type Locale } from "@nova/i18n";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useRef } from "react";
import { signOut } from "../lib/authStore";
import { cx } from "../lib/cx";
import { useLocale } from "../lib/i18n";
import { THEME_PREFERENCES, type ThemePreference } from "../lib/prefs";
import { useTheme } from "../lib/theme";
import { useAuth } from "../lib/useAuth";
import { ChevronDownIcon } from "../ui/icons";
import { railFocus } from "./Nav";

const isDemo = (import.meta.env.VITE_DEMO as string | undefined) === "1";

/** Short labels for the language switch, each written in its own language. */
const LOCALE_SHORT: Record<Locale, string> = { kk: "Қаз", ru: "Рус", en: "Eng" };

const railButton = cx(
  "inline-flex min-h-control touch:min-h-tap items-center gap-6 rounded-sm px-10 text-small font-medium",
  "text-on-rail-sub transition-colors duration-state hover:bg-rail-hover hover:text-on-rail",
  railFocus,
);

/**
 * Who is signed in (A18): the login on its own line, wrapped rather than cut,
 * then the role in words and the university. `Me` carries no full name or
 * university name yet, so the university shows only in the demo, where it is known.
 */
export function AccountCard() {
  const { t } = useLocale();
  const { me } = useAuth();
  if (!me) return null;
  return (
    <div className="grid gap-2 px-10">
      <p className="font-semibold [overflow-wrap:anywhere] text-on-rail">{me.login}</p>
      <p className="text-small text-on-rail-sub">
        {t(`role.${me.role}` as const)}
        {isDemo ? <span className="block">{t("demo.university")}</span> : null}
      </p>
    </div>
  );
}

export function SignOutButton({ className }: { className?: string }) {
  const { t } = useLocale();
  const navigate = useNavigate();

  async function handleSignOut() {
    await signOut();
    await navigate({ to: "/sign-in" });
  }

  return (
    <button
      type="button"
      onClick={() => void handleSignOut()}
      className={cx(railButton, className)}
    >
      {t("action.signOut")}
    </button>
  );
}

export function RailLanguageSwitch() {
  const { locale, setLocale, t } = useLocale();
  return (
    <div role="group" aria-label={t("language.label")} className="flex gap-4">
      {LOCALES.map((code) => (
        <button
          key={code}
          type="button"
          lang={code}
          aria-label={t(`language.${code}` as const)}
          aria-pressed={locale === code}
          onClick={() => setLocale(code)}
          className={cx(
            "min-h-control touch:min-h-tap flex-1 rounded-sm px-8 text-small font-medium transition-colors duration-state",
            "text-on-rail-sub hover:bg-rail-hover hover:text-on-rail",
            "aria-pressed:bg-rail-raised aria-pressed:text-on-rail aria-pressed:inset-ring aria-pressed:inset-ring-rail-field",
            railFocus,
          )}
        >
          {LOCALE_SHORT[code]}
        </button>
      ))}
    </div>
  );
}

export function ThemeSelect() {
  const { theme, setTheme } = useTheme();
  const { t } = useLocale();
  const id = useId();
  return (
    <div className="grid gap-4">
      <label htmlFor={id} className="text-small text-on-rail-sub">
        {t("theme.label")}
      </label>
      <div className="relative">
        <select
          id={id}
          value={theme}
          onChange={(event) => setTheme(event.target.value as ThemePreference)}
          className={cx(
            "h-control touch:h-tap touch:text-control w-full appearance-none rounded-sm border border-rail-field bg-rail-raised pr-32 pl-10",
            "text-small text-on-rail",
            railFocus,
          )}
        >
          {THEME_PREFERENCES.map((value) => (
            <option key={value} value={value}>
              {t(`theme.${value}` as const)}
            </option>
          ))}
        </select>
        <ChevronDownIcon className="pointer-events-none absolute top-1/2 right-10 -translate-y-1/2 text-on-rail-sub" />
      </div>
    </div>
  );
}

/**
 * Language and theme behind one "Settings" button (A18), so the bottom of the
 * sidebar is about the person, not the controls. A native popover: Esc, a click
 * outside and focus return come with it. It opens upward from its button, placed
 * once per opening from the button's box.
 */
export function SettingsMenu() {
  const { t } = useLocale();
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const popover = panel.current;
    if (!popover) return;
    const place = (event: Event) => {
      if ((event as ToggleEvent).newState !== "open" || !button.current) return;
      const box = button.current.getBoundingClientRect();
      popover.style.left = `${box.left}px`;
      popover.style.bottom = `${window.innerHeight - box.top + 8}px`;
    };
    popover.addEventListener("beforetoggle", place);
    return () => popover.removeEventListener("beforetoggle", place);
  }, []);

  return (
    <>
      <button ref={button} type="button" popoverTarget={id} className={railButton}>
        {t("nav.settings")}
        <ChevronDownIcon className="rotate-180" />
      </button>
      <div
        ref={panel}
        id={id}
        popover="auto"
        role="dialog"
        aria-label={t("nav.settings")}
        // No display utility here: it would beat the hidden state of a closed popover.
        className="nova-popover fixed inset-auto m-0 w-[208px] rounded-md border border-rail-field bg-rail p-12 text-on-rail"
      >
        <div className="grid gap-12">
          <RailLanguageSwitch />
          <ThemeSelect />
        </div>
      </div>
    </>
  );
}
