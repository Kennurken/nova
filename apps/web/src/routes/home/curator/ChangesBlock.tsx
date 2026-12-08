import { Link } from "@tanstack/react-router";
import { journalSearch } from "../../grades/links";
import { useRef } from "react";
import { useLocale } from "../../../lib/i18n";
import { useAuth } from "../../../lib/useAuth";
import { formatDayMonth } from "../../../lib/weeks";
import { buttonClass } from "../../../ui/Button";
import { Skeleton } from "../../../ui/States";
import { HomeBlock } from "../HomeBlock";
import { useHomeLoad, useToday } from "../useHomeLoad";
import {
  RECENT_LIMIT,
  lastEvent,
  loadCurated,
  newestGrades,
  relativeTime,
  type ChangeRow,
} from "./data";
import { useRowsEntrance } from "./Stagger";

function Skeletons() {
  return (
    <div className="grid gap-12">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="grid gap-6">
          <Skeleton className="h-16 w-1/2" />
          <Skeleton className="h-12 w-1/3" />
        </div>
      ))}
    </div>
  );
}

function Row({ row, nowMs }: { row: ChangeRow; nowMs: number }) {
  const { t, locale } = useLocale();
  const { grade, last } = row;
  const was = last?.old_points ?? null;
  const what =
    grade.kind === "class" && grade.held_on
      ? t("homeCurator.changes.classOn", { date: formatDayMonth(grade.held_on, locale) })
      : t(`homeCurator.kind.${grade.kind === "class" ? "exam" : grade.kind}`);
  return (
    <li>
      <Link
        to="/grades"
        search={journalSearch({
          group: grade.group_id,
          subject: grade.subject_id,
          term: grade.term_id,
          date: grade.held_on ?? undefined,
        })}
        className="grid gap-4 rounded-sm px-8 py-8 transition-colors duration-state hover:bg-paper stack:grid-cols-[minmax(0,1fr)_auto_minmax(0,14rem)] stack:items-center stack:gap-16"
      >
        <span className="min-w-0">
          <span className="block break-words text-table font-semibold">{row.studentName}</span>
          <span className="block break-words text-small text-sub">
            {row.subjectName}, {what}
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-8 text-table font-semibold tabular-nums">
          {was !== null && was !== grade.points ? (
            <>
              <span className="sr-only">
                {t("homeCurator.changes.was", { old: was, new: grade.points })}
              </span>
              <span aria-hidden="true">
                {was} {"→"} {grade.points}
              </span>
            </>
          ) : (
            <>
              <span className="sr-only">
                {t("homeCurator.changes.points", { points: grade.points })}
              </span>
              <span aria-hidden="true">{grade.points}</span>
            </>
          )}
          {row.corrected ? (
            <span className="rounded-sm bg-signal-tint px-6 py-4 text-micro font-semibold text-signal">
              {t("homeCurator.changes.corrected")}
            </span>
          ) : null}
        </span>
        <span className="min-w-0 text-small text-sub stack:text-right">
          <span className="block break-words">
            {last?.actor_name ?? t("homeCurator.changes.unknownActor")}
          </span>
          <span className="block">{relativeTime(grade.updated_at, nowMs, locale)}</span>
        </span>
      </Link>
    </li>
  );
}

/** The last six grades put in or corrected across the curated groups, with who and when. */
export function ChangesBlock({ index, className }: { index: number; className: string }) {
  const { t } = useLocale();
  const { me } = useAuth();
  const { iso } = useToday();
  const list = useRef<HTMLUListElement>(null);
  useRowsEntrance(list);
  const meId = me?.id ?? "";
  const load = useHomeLoad(
    async (api): Promise<{ rows: ChangeRow[]; at: number }> => {
      const { groups, term } = await loadCurated(api, meId, iso);
      if (!term || groups.length === 0) return { rows: [], at: Date.now() };
      const [perGroup, rosters, subjects] = await Promise.all([
        Promise.all(groups.map((g) => api.grades.list({ group_id: g.id, term_id: term.id }))),
        Promise.all(groups.map((g) => api.students.search({ group_id: g.id }))),
        api.structure.listSubjects(),
      ]);
      const names = new Map(rosters.flat().map((s) => [s.id, s.full_name ?? s.login]));
      const subjectNames = new Map(subjects.map((s) => [s.id, s.name]));
      const newest = newestGrades(perGroup.flat(), RECENT_LIMIT);
      const histories = await Promise.all(newest.map((g) => api.grades.history(g.id)));
      const rows = newest.map((grade, i) => {
        const events = histories[i]?.events ?? [];
        return {
          grade,
          studentName: names.get(grade.student_id) ?? "",
          subjectName: subjectNames.get(grade.subject_id) ?? "",
          last: lastEvent(events),
          corrected: events.length > 1,
        };
      });
      return { rows, at: Date.now() };
    },
    [meId, iso],
  );

  const state = load.state === "ready" && load.data?.rows.length === 0 ? "empty" : load.state;
  return (
    <HomeBlock
      index={index}
      title={t("homeCurator.changes.title")}
      state={state}
      onRetry={load.retry}
      skeleton={<Skeletons />}
      empty={{
        title: t("homeCurator.changes.emptyTitle"),
        text: t("homeCurator.changes.emptyText"),
        action: (
          <Link to="/grades" className={buttonClass("secondary")}>
            {t("homeCurator.changes.emptyAction")}
          </Link>
        ),
      }}
      className={className}
      action={
        <Link
          to="/grades"
          className="rounded-sm text-small font-semibold text-signal underline underline-offset-4"
        >
          {t("homeCurator.changes.journalLink")}
        </Link>
      }
    >
      <ul ref={list} className="-mx-8 grid divide-y divide-line">
        {load.data?.rows.map((row) => (
          <Row key={row.grade.id} row={row} nowMs={load.data?.at ?? 0} />
        ))}
      </ul>
    </HomeBlock>
  );
}
