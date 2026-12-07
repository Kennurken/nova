import { Link } from "@tanstack/react-router";
import { isDemo } from "../../lib/authStore";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { RoomPlate } from "../../ui/RoomPlate";
import { Hero } from "./Hero";
import { LandingHeader } from "./LandingHeader";
import { PilotForm } from "./PilotForm";
import { Section, SITE_WIDTH } from "./Section";

type Status = "now" | "later";

const ROLES: readonly {
  key: "student" | "teacher" | "curator" | "admin";
  items: readonly (readonly [string, Status])[];
}[] = [
  {
    key: "student",
    items: [
      ["schedule", "now"],
      ["grades", "now"],
      ["map", "now"],
      ["app", "later"],
    ],
  },
  {
    key: "teacher",
    items: [
      ["journal", "now"],
      ["reason", "now"],
      ["export", "later"],
    ],
  },
  {
    key: "curator",
    items: [
      ["search", "now"],
      ["groups", "now"],
      ["broadcast", "later"],
    ],
  },
  {
    key: "admin",
    items: [
      ["import", "now"],
      ["totp", "now"],
      ["isolation", "now"],
    ],
  },
];

const PAINS = ["room", "free", "curator", "grades"] as const;
const STEPS = ["1", "2", "3"] as const;
const TRUST = ["rls", "totp", "audit", "langs", "a11y"] as const;

/**
 * The public one-page site (DEMO-W1): what Nova is, for whom, what exists today and
 * what comes later, the engineering a reviewer can check in the demo, and the pilot
 * request form (DEMO-B5). Every claim here is something the code does now or is marked
 * "later" — no numbers, logos or testimonials.
 */
export function Landing() {
  const { t } = useLocale();
  // The keys are typed per section; one cast keeps the data tables above readable.
  const tt = t as (key: string, params?: Record<string, string | number>) => string;

  return (
    <div className="min-h-dvh bg-paper text-ink">
      <a
        href="#main"
        className="sr-only z-10 rounded-md bg-signal px-16 py-8 font-semibold whitespace-nowrap text-on-signal focus:not-sr-only focus:fixed focus:top-8 focus:left-8"
      >
        {t("nav.skip")}
      </a>
      <LandingHeader />

      <main id="main">
        <Hero />

        <Section id="pains" tone="surface" title={t("landing.pains.title")}>
          <ul className="grid gap-12 stack:grid-cols-2">
            {PAINS.map((key) => (
              <li
                key={key}
                className="grid gap-6 rounded-lg bg-surface p-20 inset-ring inset-ring-line"
              >
                <h3 className="text-body font-semibold">
                  {tt(`landing.pains.items.${key}.title`)}
                </h3>
                <p className="text-small text-pretty text-sub">
                  {tt(`landing.pains.items.${key}.text`)}
                </p>
              </li>
            ))}
          </ul>
        </Section>

        <Section id="how" tone="paper" title={t("landing.how.title")}>
          <ol className="grid gap-12 stack:grid-cols-3">
            {STEPS.map((key) => (
              <li key={key} className="grid content-start gap-8">
                <RoomPlate number={key} className="justify-self-start" />
                <h3 className="text-body font-semibold">{tt(`landing.how.steps.${key}.title`)}</h3>
                <p className="text-small text-pretty text-sub">
                  {tt(`landing.how.steps.${key}.text`)}
                </p>
              </li>
            ))}
          </ol>
        </Section>

        <Section id="roles" tone="surface" title={t("landing.roles.title")}>
          <div className="grid gap-12 stack:grid-cols-2">
            {ROLES.map((role) => (
              <div
                key={role.key}
                className="grid content-start gap-12 rounded-lg bg-surface p-20 inset-ring inset-ring-line"
              >
                <h3 className="text-body font-semibold">{tt(`landing.roles.${role.key}.title`)}</h3>
                <ul className="grid gap-8">
                  {role.items.map(([item, status]) => (
                    <li
                      key={item}
                      className="flex items-baseline justify-between gap-12 text-small"
                    >
                      <span className="text-ink">
                        {tt(`landing.roles.${role.key}.items.${item}`)}
                      </span>
                      <span
                        className={cx(
                          "shrink-0 rounded-sm px-6 py-2 text-micro font-semibold",
                          status === "now" ? "bg-signal-tint text-signal" : "bg-muted text-sub",
                        )}
                      >
                        {t(`landing.roles.status.${status}`)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Section>

        <Section
          id="trust"
          tone="paper"
          title={t("landing.trust.title")}
          lede={t("landing.trust.lede")}
        >
          <ul className="grid gap-x-32 gap-y-20 stack:grid-cols-2">
            {TRUST.map((key) => (
              <li key={key} className="grid gap-4 border-t border-line pt-12">
                <h3 className="text-body font-semibold">
                  {tt(`landing.trust.items.${key}.title`)}
                </h3>
                <p className="text-small text-pretty text-sub">
                  {tt(`landing.trust.items.${key}.text`)}
                </p>
              </li>
            ))}
          </ul>
          <p className="grid gap-4 text-small">
            <Link
              to="/sign-in"
              className="justify-self-start font-semibold text-signal underline underline-offset-4"
            >
              {t("landing.trust.tryIt")}
            </Link>
            <span className="text-sub">{t("landing.hero.demoNote")}</span>
          </p>
        </Section>

        <Section id="over" tone="surface" title={t("landing.over.title")}>
          <p className="max-w-[44rem] text-body text-pretty text-sub">{t("landing.over.text")}</p>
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
