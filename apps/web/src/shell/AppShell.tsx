import { LOCALES, type Locale } from "@nova/i18n";
import { Link, Outlet, useNavigate } from "@tanstack/react-router";
import { useId, type ReactNode } from "react";
import { signOut } from "../lib/authStore";
import { cx } from "../lib/cx";
import { useLocale } from "../lib/i18n";
import { THEME_PREFERENCES, type ThemePreference } from "../lib/prefs";
import { useTheme } from "../lib/theme";
import { useAuth } from "../lib/useAuth";
import { ChevronDownIcon } from "../ui/icons";

/** Short labels for the language switch, each written in its own language. */
const LOCALE_SHORT: Record<Locale, string> = { kk: "Қаз", ru: "Рус", en: "Eng" };

const railFocus = "focus-visible:outline-on-rail";

function NavLink({
  to,
  children,
}: {
  to: "/" | "/grades" | "/students" | "/schedule" | "/map" | "/_kit";
  children: ReactNode;
}) {
  return (
    <Link
      to={to}
      activeOptions={{ exact: true }}
      className={cx(
        "relative flex min-h-control touch:min-h-tap shrink-0 items-center rounded-sm px-10 whitespace-nowrap",
        "text-on-rail transition-colors hover:bg-rail-hover",
        "aria-[current=page]:bg-rail-raised aria-[current=page]:font-semibold",
        "before:absolute before:rounded-full before:bg-signal before:opacity-0 aria-[current=page]:before:opacity-100",
        "before:inset-x-10 before:bottom-0 before:h-4 stack:before:inset-x-auto stack:before:inset-y-8 stack:before:left-0 stack:before:h-auto stack:before:w-4",
        railFocus,
      )}
    >
      {children}
    </Link>
  );
}

function LanguageSwitch() {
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
            "min-h-control touch:min-h-tap flex-1 rounded-sm px-8 text-small font-medium transition-colors",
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

function ThemeSelect({ compact = false }: { compact?: boolean }) {
  const { theme, setTheme } = useTheme();
  const { t } = useLocale();
  const id = useId();
  return (
    <div className="grid gap-4">
      <label htmlFor={id} className={compact ? "sr-only" : "text-small text-on-rail-sub"}>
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

function UserMenu() {
  const { t } = useLocale();
  const { me } = useAuth();
  const navigate = useNavigate();
  if (!me) return null;

  async function handleSignOut() {
    await signOut();
    await navigate({ to: "/sign-in" });
  }

  return (
    <div className="grid gap-8 border-t border-rail-line pt-12">
      <p className="truncate text-small text-on-rail-sub">
        {t("signIn.signedInAs", { login: me.login })} · {t(`role.${me.role}` as const)}
      </p>
      <button
        type="button"
        onClick={() => void handleSignOut()}
        className={cx(
          "min-h-control touch:min-h-tap justify-self-start rounded-sm px-8 text-small font-medium text-on-rail-sub",
          "hover:bg-rail-hover hover:text-on-rail",
          railFocus,
        )}
      >
        {t("action.signOut")}
      </button>
    </div>
  );
}

/**
 * App shell of direction A: dark 232 px sidebar; below 900 px it becomes a
 * top bar (brand and settings, then the scrollable nav row).
 */
export function AppShell() {
  const { t } = useLocale();
  return (
    <div className="min-h-dvh stack:grid stack:grid-cols-[var(--spacing-sidebar)_minmax(0,1fr)]">
      <a
        href="#main"
        className="sr-only z-10 rounded-md bg-signal px-16 py-8 font-semibold whitespace-nowrap text-on-signal focus:not-sr-only focus:fixed focus:top-8 focus:left-8"
      >
        {t("nav.skip")}
      </a>
      <header className="bg-rail text-on-rail stack:sticky stack:top-0 stack:h-dvh stack:overflow-y-auto">
        <div className="flex h-full flex-col gap-8 p-12 stack:gap-4 stack:py-20">
          <div className="flex items-center justify-between gap-12">
            <Link
              to="/"
              className={cx(
                "flex items-center gap-10 rounded-sm px-4 stack:px-10 stack:pb-20",
                railFocus,
              )}
            >
              <span
                aria-hidden="true"
                className="grid size-24 place-items-center rounded-sm bg-signal text-body font-extrabold text-on-signal"
              >
                N
              </span>
              <span translate="no" className="text-brand font-extrabold">
                {t("app.name")}
              </span>
            </Link>
            <div className="stack:hidden">
              <LanguageSwitch />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-8 stack:block">
            <nav aria-label={t("nav.label")} className="max-w-full shrink-0 overflow-x-auto">
              <ul className="flex gap-4 stack:flex-col">
                <li>
                  <NavLink to="/">{t("nav.home")}</NavLink>
                </li>
                <li>
                  <NavLink to="/grades">{t("nav.grades")}</NavLink>
                </li>
                <li>
                  <NavLink to="/students">{t("nav.students")}</NavLink>
                </li>
                <li>
                  <NavLink to="/schedule">{t("nav.schedule")}</NavLink>
                </li>
                <li>
                  <NavLink to="/map">{t("nav.map")}</NavLink>
                </li>
                <li>
                  <NavLink to="/_kit">{t("nav.kit")}</NavLink>
                </li>
              </ul>
            </nav>
            <div className="ml-auto shrink-0 stack:hidden">
              <ThemeSelect compact />
            </div>
          </div>
          <div className="hidden gap-12 border-t border-rail-line pt-12 stack:mt-auto stack:grid">
            <LanguageSwitch />
            <ThemeSelect />
          </div>
          <div className="hidden stack:block">
            <UserMenu />
          </div>
        </div>
      </header>
      <main
        id="main"
        tabIndex={-1}
        className="min-w-0 px-content-x-compact py-content-y-compact stack:px-content-x stack:py-content-y focus:outline-none"
      >
        <Outlet />
      </main>
    </div>
  );
}
