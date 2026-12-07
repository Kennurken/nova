import { isDemo } from "../../lib/authStore";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { Hero } from "./Hero";
import { HowSteps } from "./HowSteps";
import { LandingHeader } from "./LandingHeader";
import { OverFlow } from "./OverFlow";
import { Pains } from "./Pains";
import { PilotForm } from "./PilotForm";
import { RoleTabs } from "./RoleTabs";
import { Section, SITE_WIDTH } from "./Section";
import { Trust } from "./Trust";

/**
 * The public one-page site (DEMO-W1, FE1): what Nova is, for whom, what exists today and
 * what comes later, the engineering a reviewer can check in the demo, and the pilot
 * request form (DEMO-B5). Every claim here is something the code does now or is marked
 * "later": no numbers, logos or testimonials. Each section has its own layout.
 */
export function Landing() {
  const { t } = useLocale();

  return (
    <div className="min-h-dvh bg-paper text-ink">
      <a
        href="#main"
        className="sr-only z-30 rounded-md bg-signal px-16 py-8 font-semibold whitespace-nowrap text-on-signal focus:not-sr-only focus:fixed focus:top-8 focus:left-8"
      >
        {t("nav.skip")}
      </a>
      <LandingHeader />

      <main id="main">
        <Hero />
        <Section id="pains" tone="surface" title={t("landing.pains.title")}>
          <Pains />
        </Section>
        <Section id="how" tone="paper" title={t("landing.how.title")}>
          <HowSteps />
        </Section>
        <Section id="roles" tone="surface" title={t("landing.roles.title")}>
          <RoleTabs />
        </Section>
        <Section
          id="trust"
          tone="paper"
          title={t("landing.trust.title")}
          lede={t("landing.trust.lede")}
        >
          <Trust />
        </Section>
        <Section
          id="over"
          tone="surface"
          title={t("landing.over.title")}
          lede={t("landing.over.text")}
        >
          <OverFlow />
        </Section>
        <Section
          id="pilot"
          tone="paper"
          title={t("landing.pilot.title")}
          lede={t("landing.pilot.lede")}
        >
          <PilotForm demo={isDemo} />
        </Section>
      </main>

      <footer className="border-t border-line bg-surface">
        <div
          className={cx(
            SITE_WIDTH,
            "flex flex-wrap justify-between gap-12 py-20 text-small text-sub",
          )}
        >
          <span>{t("landing.footer.rights")}</span>
          {isDemo ? <span>{t("landing.footer.demo")}</span> : null}
        </div>
      </footer>
    </div>
  );
}
