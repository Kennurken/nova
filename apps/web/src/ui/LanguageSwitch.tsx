import { LOCALES, type Locale } from "@nova/i18n";
import { cx } from "../lib/cx";
import { useLocale } from "../lib/i18n";

const LOCALE_SHORT: Record<Locale, string> = { kk: "Қаз", ru: "Рус", en: "Eng" };

/** kk / ru / en buttons for light surfaces (sign-in, the public site). */
export function LanguageSwitch() {
  const { locale, setLocale, t } = useLocale();
  return (
    <div role="group" aria-label={t("language.label")} className="flex gap-4">
      {LOCALES.map((code) => (
        <button
          key={code}
          type="button"
          lang={code}
          // The visible short name is the accessible name (WCAG 2.5.3, voice control); the full one is a tooltip.
          title={t(`language.${code}` as const)}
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
