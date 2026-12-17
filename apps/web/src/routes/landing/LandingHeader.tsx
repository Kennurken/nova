import { Link } from "@tanstack/react-router";
import { useRef } from "react";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { buttonClass } from "../../ui/Button";
import { LanguageSwitch } from "../../ui/LanguageSwitch";
import { SITE_WIDTH } from "./Section";

export const LANDING_ANCHORS = ["how", "roles", "trust", "pilot"] as const;

const anchorClass =
  "inline-flex min-h-control touch:min-h-tap items-center rounded-sm px-10 whitespace-nowrap text-sub transition-colors duration-state hover:bg-paper hover:text-ink";

/**
 * The site header: one 64 px row with its border (A10). From 900 px it holds the anchors, the languages
 * and the demo button; below that only the logo, "Demo" and "Menu" stay, and the anchors
 * and languages move into a modal `<dialog>` (focus trap and Esc come with it).
 */
export function LandingHeader() {
  const { t } = useLocale();
  const menu = useRef<HTMLDialogElement>(null);
  const close = () => menu.current?.close();

  return (
    <header className="sticky top-safe z-20 border-b border-line bg-surface">
      <div className={cx(SITE_WIDTH, "flex h-[63px] items-center gap-16")}>
        <a href="#main" className="flex shrink-0 items-center gap-10 rounded-sm">
          <span
            aria-hidden="true"
            className="grid size-24 place-items-center rounded-sm bg-signal text-body font-extrabold text-on-signal"
          >
            N
          </span>
          <span translate="no" className="text-brand font-extrabold">
            {t("app.name")}
          </span>
        </a>

        <nav aria-label={t("landing.nav.label")} className="hidden stack:block">
          <ul className="flex gap-4 text-small font-medium">
            {LANDING_ANCHORS.map((id) => (
              <li key={id}>
                <a href={`#${id}`} className={anchorClass}>
                  {t(`landing.nav.${id}`)}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="ml-auto flex items-center gap-8">
          <div className="hidden stack:block">
            <LanguageSwitch />
          </div>
          <Link to="/sign-in" className={buttonClass("secondary", "whitespace-nowrap")}>
            <span className="stack:hidden">{t("landing.nav.demo")}</span>
            <span className="hidden stack:inline">{t("landing.hero.ctaDemo")}</span>
          </Link>
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => menu.current?.showModal()}
            className={buttonClass("quiet", "stack:hidden")}
          >
            {t("landing.nav.menu")}
          </button>
        </div>
      </div>

      <dialog
        ref={menu}
        aria-label={t("landing.nav.menu")}
        // A click on the backdrop lands on the dialog itself: close, as Esc does.
        onClick={(event) => event.target === event.currentTarget && close()}
        className="m-0 mt-0 w-full max-w-none bg-surface p-0 text-ink backdrop:bg-ink/40 stack:hidden"
      >
        <div className="grid gap-20 px-20 pt-12 pb-24">
          <div className="flex h-[40px] items-center justify-between gap-12">
            <span className="text-small font-semibold text-sub">{t("landing.nav.label")}</span>
            <button type="button" onClick={close} className={buttonClass("quiet")}>
              {t("landing.nav.close")}
            </button>
          </div>
          <nav aria-label={t("landing.nav.label")}>
            <ul className="grid text-body font-medium">
              {LANDING_ANCHORS.map((id) => (
                <li key={id} className="border-b border-line last:border-b-0">
                  <a
                    href={`#${id}`}
                    onClick={close}
                    className="flex min-h-tap items-center rounded-sm px-4 text-ink hover:bg-paper"
                  >
                    {t(`landing.nav.${id}`)}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <LanguageSwitch />
        </div>
      </dialog>
    </header>
  );
}
