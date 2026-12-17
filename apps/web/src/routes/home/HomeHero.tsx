import type { Me, TermOut } from "@nova/api-client";
import { Suspense, lazy, useEffect, useLayoutEffect, useRef } from "react";
import { withReload } from "../../lib/chunkReload";
import { useNarrow } from "../../lib/useNarrow";
import { useLocale } from "../../lib/i18n";
import { animate, staggerDelay } from "../../lib/motion";
import { useHomeEntrance } from "./entrance";
import { useHomeLoad, useToday } from "./useHomeLoad";

/**
 * First name for the greeting. Full names are written "Фамилия Имя Отчество", so the
 * first name is the second word. A one-word name or none at all falls back to the login.
 */
export function firstNameOf(me: Pick<Me, "full_name" | "login">): string {
  const words = (me.full_name ?? "").trim().split(/\s+/).filter(Boolean);
  return words[1] ?? me.login;
}

/** The term that is running today, or the first one the server returned. */
export function currentTerm(terms: readonly TermOut[]): TermOut | undefined {
  return terms.find((term) => term.week !== null) ?? terms[0];
}

type Daypart = "Morning" | "Day" | "Evening";

function daypartOf(hour: number): Daypart {
  if (hour >= 5 && hour < 12) return "Morning";
  if (hour < 18 && hour >= 12) return "Day";
  return "Evening";
}

const ParticleStage = lazy(withReload(() => import("../../ui/ParticleStage")));

/** Entrance of the hero: its text lines rise 8 px and fade in, 40 ms apart. */
const LINE_SHIFT = "8px";
/** The drift starts after the lines have settled. */
const DRIFT_DELAY_MS = 900;

/**
 * The greeting card at the top of every role home: a time-of-day greeting with the first
 * name (the page's `h1`), today's weekday and date, the term and its week, the university.
 * The only motion here is one entrance, then the slow gradient drift; on wide screens the
 * brand N made of dots answers the cursor (DF16). Reduced motion: still.
 */
export function HomeHero({ me }: { me: Me }) {
  const { t, locale } = useLocale();
  const entrance = useHomeEntrance();
  const narrow = useNarrow();
  const today = useToday();
  const lines = useRef<HTMLDivElement>(null);
  const terms = useHomeLoad((api) => api.structure.listTerms({ on: today.iso }), [today.iso]);

  const term = terms.data ? currentTerm(terms.data) : undefined;
  const hour = Math.floor(today.nowMinutes / 60);
  const greeting = t(`home.greeting${daypartOf(hour)}`, { name: firstNameOf(me) });
  const date = new Date().toLocaleDateString(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const termLine = term
    ? term.week
      ? t("home.termWeek", { term: term.name, week: term.week.number })
      : term.name
    : null;

  useEffect(() => {
    document.title = `${greeting} | ${t("app.name")}`;
  }, [greeting, t]);

  useLayoutEffect(() => {
    if (!entrance || !lines.current) return;
    const running = [...lines.current.children].map((line, i) =>
      animate(
        line,
        [
          { opacity: 0, translate: `0 ${LINE_SHIFT}` },
          { opacity: 1, translate: "0 0" },
        ],
        { duration: "enter", delay: staggerDelay(i) },
      ),
    );
    return () => running.forEach((run) => run?.cancel());
  }, [entrance]);

  return (
    <section
      aria-label={t("home.heroLabel")}
      className="relative mb-16 overflow-hidden rounded-lg bg-grad-hero px-20 py-24 text-on-grad animate-grad-drift stack:px-28 stack:py-28"
      style={entrance ? { animationDelay: `${DRIFT_DELAY_MS}ms` } : undefined}
    >
      {narrow ? null : (
        <Suspense fallback={null}>
          <ParticleStage
            words={["N"]}
            dots={420}
            tone="onGradient"
            className="!absolute inset-y-0 right-0 w-[min(20rem,32%)]"
          />
        </Suspense>
      )}
      <div ref={lines} className="relative grid max-w-measure gap-8">
        <h1 className="text-headline">{greeting}</h1>
        <p className="text-lead text-on-grad-sub first-letter:uppercase">{date}</p>
        <p className="flex flex-wrap gap-x-16 gap-y-4 text-body font-medium text-on-grad-sub">
          {termLine ? (
            <span>{termLine}</span>
          ) : terms.state === "loading" ? (
            // Holds the term's place, so the university name does not jump to a new line.
            <span aria-hidden="true" className="flex h-[1lh] w-[14rem] max-w-full items-center">
              <span className="block h-[0.7em] w-full rounded-sm bg-on-grad/25 motion-safe:animate-pulse" />
            </span>
          ) : null}
          {me.university ? <span translate="no">{me.university.name}</span> : null}
        </p>
      </div>
    </section>
  );
}
