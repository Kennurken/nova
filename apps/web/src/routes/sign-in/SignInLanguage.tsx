import { LOCALES } from "@nova/i18n";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";

/**
 * kk / ru / en for the sign-in screen. The visible text is the full language name, so the
 * accessible name contains it (WCAG 2.5.3); the shared `ui/LanguageSwitch` shows "Рус" with
 * the label "Русский", which axe reports as `label-content-name-mismatch`.
 */
export function SignInLanguage() {
  const { locale, setLocale, t } = useLocale();
  return (
    <div role="group" aria-label={t("language.label")} className="flex flex-wrap justify-end gap-4">
      {LOCALES.map((code) => (
        <button
          key={code}
          type="button"
          lang={code}
          aria-pressed={locale === code}
          onClick={() => setLocale(code)}
          className={cx(
            "min-h-control touch:min-h-tap rounded-sm border border-line px-8 text-small font-medium transition-colors",
            "text-sub hover:bg-paper",
            "aria-pressed:border-transparent aria-pressed:bg-signal aria-pressed:text-on-signal",
          )}
        >
          {t(`language.${code}` as const)}
        </button>
      ))}
    </div>
  );
}
