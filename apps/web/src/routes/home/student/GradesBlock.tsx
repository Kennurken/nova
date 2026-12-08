import type { GradeEventOut, GradeOut } from "@nova/api-client";
import { Link } from "@tanstack/react-router";
import { useLayoutEffect, useRef } from "react";
import { useLocale } from "../../../lib/i18n";
import { animate, staggerDelay } from "../../../lib/motion";
import { buttonClass } from "../../../ui/Button";
import { AlertIcon, CheckIcon } from "../../../ui/icons";
import { formatDayMonth } from "../../../lib/weeks";
import { HomeBlock } from "../HomeBlock";
import { currentTerm } from "../HomeHero";
import { useHomeEntrance } from "../entrance";
import { useHomeLoad, useToday } from "../useHomeLoad";
import { LOW_SCORE } from "./lessons";
import { RowsSkeleton } from "./skeletons";

const RECENT = 6;

interface Row {
  grade: GradeOut;
  subject: string;
  events: GradeEventOut[];
}

/** The last grades of the signed-in student, newest first, each with its audit events. */
export async function loadRecentGrades(
  api: Parameters<Parameters<typeof useHomeLoad>[0]>[0],
  today: string,
): Promise<Row[]> {
  const terms = await api.structure.listTerms({ on: today });
  const term = currentTerm(terms);
  const [grades, subjects] = await Promise.all([
    api.grades.list(term ? { term_id: term.id } : {}),
    api.structure.listSubjects(),
  ]);
  const names = new Map(subjects.map((s) => [s.id, s.name]));
  const recent = [...grades]
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    .slice(0, RECENT);
  return Promise.all(
    recent.map(async (grade) => ({
      grade,
      subject: names.get(grade.subject_id) ?? "",
      events: (await api.grades.history(grade.id)).events,
    })),
  );
}

function useRowsEntrance(count: number) {
  const entrance = useHomeEntrance();
  const list = useRef<HTMLOListElement>(null);
  useLayoutEffect(() => {
    if (!entrance || !list.current) return;
    const running = [...list.current.children].map((row, i) =>
      animate(
        row as HTMLElement,
        [
          { opacity: 0, translate: "0 6px" },
          { opacity: 1, translate: "0 0" },
        ],
        { duration: "enter", delay: 200 + staggerDelay(i), fill: "backwards" },
      ),
    );
    return () => running.forEach((a) => a?.cancel());
  }, [entrance, count]);
  return list;
}

function GradeRow({ row }: { row: Row }) {
  const { t, locale } = useLocale();
  const { grade, events } = row;
  const low = grade.points < LOW_SCORE;
  const corrected = events.length > 1;
  const was = corrected ? events[events.length - 1]?.old_points : null;
  const kind =
    grade.kind === "class" && grade.held_on
      ? t("homeStudent.classOn", { date: formatDayMonth(grade.held_on, locale) })
      : t(`gradeKind.${grade.kind}` as const);
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-12 border-b border-line py-10 last:border-0">
      <div className="min-w-0">
        <p className="font-semibold break-words text-ink">{row.subject}</p>
        <p className="flex flex-wrap items-center gap-x-8 gap-y-2 text-small text-sub">
          <span>{kind}</span>
          {corrected ? (
            <span className="rounded-sm bg-signal-tint px-6 font-medium text-signal">
              {t("homeStudent.corrected")}
              {was !== null && was !== undefined
                ? `, ${t("homeStudent.was", { points: was })}`
                : ""}
            </span>
          ) : null}
        </p>
      </div>
      <div className="grid justify-items-end gap-2">
        <p className="text-section-title font-extrabold tabular-nums text-ink">
          <span className="sr-only">{t("homeStudent.points", { points: grade.points })}</span>
          <span aria-hidden="true">{grade.points}</span>
        </p>
        <p
          className={
            low
              ? "flex items-center gap-4 text-small font-medium text-busy"
              : "flex items-center gap-4 text-small text-sub"
          }
        >
          {low ? <AlertIcon aria-hidden="true" /> : <CheckIcon aria-hidden="true" />}
          {low ? t("homeStudent.low") : t("homeStudent.ok")}
        </p>
      </div>
    </li>
  );
}

export function GradesBlock({ index, className }: { index: number; className: string }) {
  const { t } = useLocale();
  const today = useToday();
  const load = useHomeLoad((api) => loadRecentGrades(api, today.iso), [today.iso]);
  const rows = load.data ?? [];
  const list = useRowsEntrance(rows.length);
  const state = load.state === "ready" && rows.length === 0 ? "empty" : load.state;
  const journal = (
    <Link to="/grades" className={buttonClass("quiet")}>
      {t("homeStudent.openJournal")}
    </Link>
  );
  return (
    <HomeBlock
      index={index}
      title={t("homeStudent.gradesTitle")}
      action={rows.length > 0 ? journal : undefined}
      state={state}
      onRetry={load.retry}
      skeleton={<RowsSkeleton rows={4} />}
      empty={{
        title: t("homeStudent.gradesEmptyTitle"),
        text: t("homeStudent.gradesEmptyText"),
        action: journal,
      }}
      className={className}
    >
      <ol ref={list} className="grid">
        {rows.map((row) => (
          <GradeRow key={row.grade.id} row={row} />
        ))}
      </ol>
    </HomeBlock>
  );
}
