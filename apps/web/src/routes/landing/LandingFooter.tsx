import { Link } from "@tanstack/react-router";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { buttonClass } from "../../ui/Button";
import { LanguageSwitch } from "../../ui/LanguageSwitch";
import { LANDING_ANCHORS } from "./LandingHeader";
import { SITE_WIDTH } from "./Section";

/**
 * The footer (A09): the anchors again, the language, the demo, and the fictional-data
 * note. Legal links (privacy, terms) join here once their texts exist (step L1); until
 * then there are none rather than links to empty pages.
 */
export function LandingFooter() {
  const { t } = useLocale();
  return (
    <footer className="border-t border-line bg-surface">
      <div
        className={cx(
          SITE_WIDTH,
          "grid gap-32 py-48 stack:grid-cols-[minmax(0,1fr)_auto_auto] stack:items-start stack:gap-48",
        )}
      >
        <div className="grid content-start gap-12">
          <span className="flex items-center gap-10">
            <span
              aria-hidden="true"
              className="grid size-24 place-items-center rounded-sm bg-signal text-body font-extrabold text-on-signal"
            >
              N
            </span>
            <span translate="no" className="text-brand font-extrabold">
              {t("app.name")}
            </span>
          </span>
          <p className="max-w-[24rem] text-small text-sub">{t("landing.footer.demo")}</p>
        </div>
        <nav aria-label={t("landing.footer.nav")}>
          <ul className="grid gap-4 text-small font-medium">
            {LANDING_ANCHORS.map((id) => (
              <li key={id}>
                <a
                  href={`#${id}`}
                  className="inline-flex min-h-control touch:min-h-tap items-center rounded-sm text-sub transition-colors duration-state hover:text-ink"
                >
                  {t(`landing.nav.${id}`)}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="grid content-start justify-items-start gap-12">
          <LanguageSwitch />
          <Link to="/sign-in" className={buttonClass("secondary")}>
            {t("landing.hero.ctaDemo")}
          </Link>
        </div>
      </div>
      <div className="border-t border-line">
        <p className={cx(SITE_WIDTH, "py-16 text-small text-sub")}>{t("landing.footer.rights")}</p>
      </div>
    </footer>
  );
}
