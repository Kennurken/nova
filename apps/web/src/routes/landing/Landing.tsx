import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { isDemo } from "../../lib/authStore";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { buttonClass } from "../../ui/Button";
import { RoomPlate } from "../../ui/RoomPlate";
import { StatusChip } from "../../ui/StatusChip";
import { LanguageSwitch } from "../../ui/LanguageSwitch";
import { PilotForm } from "./PilotForm";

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
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-[72rem] flex-wrap items-center gap-12 px-20 py-12">
          <a href="#main" className="flex items-center gap-10 rounded-sm">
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
          <nav
            aria-label={t("landing.nav.label")}
            className="order-3 w-full stack:order-none stack:w-auto"
          >
            <ul className="flex gap-4 overflow-x-auto text-small font-medium">
              {(["how", "roles", "trust", "pilot"] as const).map((id) => (
                <li key={id}>
                  <a
                    href={`#${id}`}
                    className="inline-flex min-h-control touch:min-h-tap items-center rounded-sm px-8 whitespace-nowrap text-sub hover:bg-paper hover:text-ink"
                  >
                    {t(`landing.nav.${id}`)}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="ml-auto flex items-center gap-8">
            <LanguageSwitch />
            <Link to="/sign-in" className={buttonClass("secondary")}>
              {t("landing.nav.signIn")}
            </Link>
          </div>
        </div>
      </header>

      <main id="main">
        <section className="mx-auto grid max-w-[72rem] items-center gap-32 px-20 py-48 stack:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] stack:py-64">
          <div className="grid gap-20">
            <h1 className="text-[clamp(2rem,4vw+1rem,3.25rem)] leading-[1.08] font-extrabold tracking-[-0.02em] text-balance">
              {t("landing.hero.title")}
            </h1>
            <p className="max-w-[38rem] text-[1.0625rem] leading-relaxed text-pretty text-sub">
              {t("landing.hero.lede")}
            </p>
            <div className="flex flex-wrap gap-12">
              <a href="#pilot" className={buttonClass("primary")}>
                {t("landing.hero.ctaPilot")}
              </a>
              <Link to="/sign-in" className={buttonClass("secondary")}>
                {t("landing.hero.ctaDemo")}
              </Link>
            </div>
            <p className="text-small text-sub">{t("landing.hero.demoNote")}</p>
          </div>
          <StudentCard />
        </section>

        <Section id="pains" title={t("landing.pains.title")}>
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

        <Section id="how" title={t("landing.how.title")}>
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

        <Section id="roles" title={t("landing.roles.title")}>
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

        <Section id="trust" title={t("landing.trust.title")} lede={t("landing.trust.lede")}>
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
          <p className="mt-20 text-small">
            <Link to="/sign-in" className="font-semibold text-signal underline underline-offset-4">
              {t("landing.trust.tryIt")}
            </Link>
          </p>
        </Section>

        <Section id="over" title={t("landing.over.title")}>
          <p className="max-w-[44rem] text-body text-pretty text-sub">{t("landing.over.text")}</p>
        </Section>

        <Section id="pilot" title={t("landing.pilot.title")} lede={t("landing.pilot.lede")}>
          <PilotForm demo={isDemo} />
        </Section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-[72rem] flex-wrap justify-between gap-12 px-20 py-20 text-small text-sub">
          <span>{t("landing.footer.rights")}</span>
          {isDemo ? <span>{t("landing.footer.demo")}</span> : null}
        </div>
      </footer>
    </div>
  );
}

function Section({
  id,
  title,
  lede,
  children,
}: {
  id: string;
  title: string;
  lede?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-16 border-t border-line">
      <div className="mx-auto grid max-w-[72rem] gap-20 px-20 py-48">
        <div className="grid gap-8">
          <h2
            id={`${id}-title`}
            className="text-[1.75rem] leading-tight font-extrabold tracking-[-0.01em] text-balance"
          >
            {title}
          </h2>
          {lede ? <p className="max-w-[44rem] text-body text-pretty text-sub">{lede}</p> : null}
        </div>
        {children}
      </div>
    </section>
  );
}

/** The product, not a picture of it: the same plate and chip the cabinets use. */
function StudentCard() {
  const { t } = useLocale();
  return (
    <figure className="grid gap-12 rounded-lg bg-surface p-20 shadow-sm inset-ring inset-ring-line">
      <figcaption className="text-small font-semibold text-sub">
        {t("landing.hero.cardLabel")}
      </figcaption>
      <div className="grid gap-12 rounded-md bg-paper p-16">
        <p className="text-small text-sub">{t("landing.hero.cardNext")}</p>
        <div className="flex items-start justify-between gap-12">
          <div className="grid gap-4">
            <p className="text-body font-semibold text-pretty">{t("landing.hero.cardSubject")}</p>
            <p className="text-small text-sub tabular-nums">{t("landing.hero.cardMeta")}</p>
            <p className="text-small text-sub">{t("landing.hero.cardWhere")}</p>
          </div>
          <RoomPlate number="201" className="shrink-0" />
        </div>
        <StatusChip status="free" until="11:40" className="justify-self-start" />
      </div>
      <div className="grid gap-4 rounded-md bg-paper p-16">
        <p className="text-small text-sub">{t("landing.hero.cardGrade")}</p>
        <p className="text-body font-semibold tabular-nums">{t("landing.hero.cardGradeValue")}</p>
        <p className="text-small text-sub">{t("landing.hero.cardHistory")}</p>
      </div>
    </figure>
  );
}
