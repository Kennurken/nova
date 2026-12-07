import { LOCALES, type Locale } from "@nova/i18n";
import type { ReactNode } from "react";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { CheckIcon } from "../../ui/icons";

const LOCALE_SHORT: Record<Locale, string> = { kk: "Қаз", ru: "Рус", en: "Eng" };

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
            "min-h-control touch:min-h-tap rounded-sm border border-line px-10 text-small font-medium transition-colors",
            "text-sub hover:bg-paper",
            "aria-pressed:border-transparent aria-pressed:bg-signal aria-pressed:text-on-signal",
          )}
        >
          {LOCALE_SHORT[code]}
        </button>
      ))}
    </div>
  );
}

function Pitch() {
  const { t } = useLocale();
  return (
    <div className="hidden flex-col justify-center gap-24 bg-rail px-48 py-32 text-on-rail stack:flex">
      <h2 className="max-w-[16ch] text-login-title font-bold">{t("signIn.side.title")}</h2>
      <ul className="grid gap-16 text-on-rail-sub">
        {(["point1", "point2", "point3"] as const).map((key) => (
          <li key={key} className="flex items-start gap-10">
            <span className="mt-2 flex size-20 shrink-0 items-center justify-center rounded-full bg-rail-raised text-signal">
              <CheckIcon />
            </span>
            <span className="max-w-[44ch]">{t(`signIn.side.${key}`)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface SignInLayoutProps {
  children: ReactNode;
}

/** Split screen of direction A: the form on the left, the pitch on the right; one column below 900 px. */
export function SignInLayout({ children }: SignInLayoutProps) {
  const { t } = useLocale();
  return (
    <div className="grid min-h-dvh stack:grid-cols-[minmax(0,440px)_1fr]">
      <div className="grid content-center gap-20 bg-surface px-20 py-32 stack:px-48">
        <div className="flex items-center justify-between gap-12">
          <div className="flex items-center gap-10">
            <span
              aria-hidden="true"
              className="grid size-24 place-items-center rounded-sm bg-signal text-body font-extrabold text-on-signal"
            >
              Z
            </span>
            <span translate="no" className="text-brand font-extrabold text-ink">
              {t("app.name")}
            </span>
          </div>
          <LanguageSwitch />
        </div>
        {children}
      </div>
      <Pitch />
    </div>
  );
}
