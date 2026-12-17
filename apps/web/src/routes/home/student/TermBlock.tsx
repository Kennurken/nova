import type { GradeOut } from "@nova/api-client";
import { Link } from "@tanstack/react-router";
import { useLayoutEffect, useRef } from "react";
import { useLocale } from "../../../lib/i18n";
import { animate } from "../../../lib/motion";
import { buttonClass } from "../../../ui/Button";
import { mean } from "../../grades/gradeStats";
import { CountUp } from "../CountUp";
import { HomeBlock } from "../HomeBlock";
import { currentTerm } from "../HomeHero";
import { useHomeEntrance } from "../entrance";
import { useHomeLoad, useToday } from "../useHomeLoad";
import { TilesSkeleton } from "./skeletons";

const RADIUS = 44;

export interface TermNumbers {
  average: number;
  graded: number;
  midterm1: number | null;
}

/** Real numbers from this term's grades: nothing here is estimated. */
export function termNumbers(grades: readonly GradeOut[]): TermNumbers | null {
  if (grades.length === 0) return null;
  return {
    average: mean(grades.map((g) => g.points)) ?? 0,
    graded: grades.filter((g) => g.kind === "class").length,
    midterm1: grades.find((g) => g.kind === "midterm1")?.points ?? null,
  };
}

/** The ring fills from 0 to the average on the first visit; otherwise it is simply full to that mark. */
function Ring({ value }: { value: number }) {
  const { t, locale } = useLocale();
  const entrance = useHomeEntrance();
  const arc = useRef<SVGCircleElement>(null);
  const fraction = Math.min(Math.max(value / 100, 0), 1);
  useLayoutEffect(() => {
    if (!entrance || !arc.current) return;
    const run = animate(
      arc.current,
      [{ strokeDashoffset: 1 }, { strokeDashoffset: 1 - fraction }],
      { duration: "draw", easing: "inOut", delay: 200, fill: "backwards" },
    );
    return () => run?.cancel();
  }, [entrance, fraction]);
  const label = t("homeStudent.ringLabel", {
    value: value.toLocaleString(locale, { maximumFractionDigits: 1 }),
  });
  return (
    <div className="relative size-[7rem] shrink-0">
      <svg viewBox="0 0 100 100" role="img" aria-label={label} className="size-full -rotate-90">
        <circle cx={50} cy={50} r={RADIUS} fill="none" strokeWidth={8} className="stroke-line" />
        <circle
          ref={arc}
          cx={50}
          cy={50}
          r={RADIUS}
          pathLength={1}
          fill="none"
          strokeWidth={8}
          strokeLinecap="round"
          strokeDasharray="1"
          strokeDashoffset={1 - fraction}
          className="stroke-signal"
        />
      </svg>
      <p
        aria-hidden="true"
        className="absolute inset-0 grid place-items-center text-section-title font-extrabold text-ink"
      >
        <CountUp
          value={value}
          format={(n) =>
            n.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
          }
        />
      </p>
    </div>
  );
}

export function TermBlock({ index, className }: { index: number; className: string }) {
  const { t } = useLocale();
  const today = useToday();
  const load = useHomeLoad(
    async (api) => {
      const term = currentTerm(await api.structure.listTerms({ on: today.iso }));
      return termNumbers(await api.grades.list(term ? { term_id: term.id } : {}));
    },
    [today.iso],
  );
  const data = load.data;
  const state = load.state === "ready" && !data ? "empty" : load.state;
  return (
    <HomeBlock
      index={index}
      title={t("homeStudent.termTitle")}
      tone="tile"
      state={state}
      onRetry={load.retry}
      skeleton={<TilesSkeleton />}
      empty={{
        title: t("homeStudent.termEmptyTitle"),
        text: t("homeStudent.termEmptyText"),
        action: (
          <Link to="/grades" className={buttonClass("secondary")}>
            {t("homeStudent.openJournal")}
          </Link>
        ),
      }}
      className={className}
    >
      {data ? (
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-16">
          <div className="grid justify-items-center gap-4">
            <Ring value={data.average} />
            <p className="text-small text-sub">{t("homeStudent.average")}</p>
          </div>
          <dl className="grid gap-12">
            <div>
              <dt className="text-small text-sub">{t("homeStudent.graded")}</dt>
              <dd className="text-lead font-bold text-ink">
                <CountUp value={data.graded} />
              </dd>
            </div>
            <div>
              <dt className="text-small text-sub">{t("homeStudent.midterm")}</dt>
              <dd className="text-lead font-bold text-ink">
                {data.midterm1 === null ? (
                  <span className="text-body font-medium text-sub">{t("homeStudent.notYet")}</span>
                ) : (
                  <CountUp value={data.midterm1} />
                )}
              </dd>
            </div>
          </dl>
        </div>
      ) : null}
    </HomeBlock>
  );
}
