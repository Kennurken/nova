import { Link } from "@tanstack/react-router";
import { Suspense, lazy } from "react";
import { withReload } from "../../lib/chunkReload";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { useNarrow } from "../../lib/useNarrow";
import { buttonClass } from "../../ui/Button";
import { SITE_WIDTH } from "./Section";

const ParticleStage = lazy(withReload(() => import("../../ui/ParticleStage")));

/**
 * The first screen (FE1.1, DF16, DF17): what Nova is in one line, two actions, and the N
 * made of dots that part around the cursor and turn into what a student finds in Nova. The
 * strip on a phone is wide and low, so there it starts from the whole name. Ken, 2026-12-19:
 * dropped the floor-plan moment that used to sit under this (too scattered, too minimal on
 * its own) — the product tour on `/sign-in` and the demo carry that job now.
 */
export function Hero() {
  const { t } = useLocale();
  const narrow = useNarrow();
  const words = [
    narrow ? t("app.name") : "N",
    t("nav.schedule"),
    t("nav.map"),
    t("particles.grades"),
    t("particles.group"),
  ];
  return (
    <section aria-labelledby="hero-title" className="bg-paper">
      <div
        className={cx(
          SITE_WIDTH,
          "grid items-center gap-24 pt-[20px] pb-[48px]",
          "stack:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] stack:gap-48 stack:pt-[32px] stack:pb-[48px]",
        )}
      >
        <div className="h-[9.5rem] stack:order-2 stack:h-[min(31rem,62dvh)]">
          <Suspense fallback={null}>
            <ParticleStage words={words} dots={4000} mirror className="size-full" />
          </Suspense>
        </div>
        <div className="grid content-center gap-24">
          <h1 id="hero-title" className="text-display">
            {t("landing.hero.title")}
          </h1>
          <p className="max-w-[34rem] text-lead text-sub">{t("landing.hero.lede")}</p>
          <div className="flex flex-wrap gap-12">
            <a href="#pilot" className={buttonClass("primary")}>
              {t("landing.hero.ctaPilot")}
            </a>
            <Link to="/sign-in" className={buttonClass("secondary")}>
              {t("landing.hero.ctaDemo")}
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
