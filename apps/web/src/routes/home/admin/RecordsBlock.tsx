import { useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import type { GradeEventOut, GradeOut } from "@nova/api-client";
import { cx } from "../../../lib/cx";
import { useLocale } from "../../../lib/i18n";
import { formatDayMonth } from "../../../lib/weeks";
import { buttonClass } from "../../../ui/Button";
import { Skeleton } from "../../../ui/States";
import { HomeBlock } from "../HomeBlock";
import { useHomeLoad } from "../useHomeLoad";
import { formatAgo, pageAll } from "./data";
import { useStaggerRows } from "./useStaggerRows";

const ROWS = 6;

interface RecordRow {
  grade: GradeOut;
  events: GradeEventOut[];
  student: string | null;
  subject: string | null;
}

function RecordsSkeleton() {
  return (
    <div className="grid gap-12" aria-hidden="true">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="grid gap-4">
          <Skeleton className="h-16 w-1/2" />
          <Skeleton className="h-16 w-3/4" />
        </div>
      ))}
    </div>
  );
}

function RecordsList({ rows }: { rows: RecordRow[] }) {
  const { t, locale } = useLocale();
  const list = useRef<HTMLUListElement>(null);
  useStaggerRows(list);
  const [nowMs] = useState(() => Date.now());
  const num = (n: number) => n.toLocaleString(locale);

  const kindOf = (grade: GradeOut) =>
    grade.kind === "class"
      ? t("homeAdmin.records.classKind", {
          date: grade.held_on ? formatDayMonth(grade.held_on, locale) : "",
        })
      : t(`homeAdmin.records.${grade.kind}`);

  return (
    <ul ref={list} aria-label={t("homeAdmin.records.list")} className="divide-y divide-line">
      {rows.map(({ grade, events, student, subject }, i) => {
        const last = events[events.length - 1];
        const changed = last?.old_points != null;
        return (
          <li key={grade.id} className={cx("grid gap-2 py-10", i === 0 && "pt-0")}>
            <div className="flex items-baseline justify-between gap-12">
              <span className="min-w-0 break-words font-semibold">
                {student ?? t("homeAdmin.records.unknownStudent")}
              </span>
              <span className="shrink-0 font-bold tabular-nums">
                {last && changed ? (
                  <>
                    <span aria-hidden="true">
                      {num(last.old_points ?? 0)} → {num(last.new_points)}
                    </span>
                    <span className="sr-only">
                      {t("homeAdmin.records.changed", {
                        from: num(last.old_points ?? 0),
                        to: num(last.new_points),
                      })}
                    </span>
                  </>
                ) : (
                  <>
                    <span aria-hidden="true">{num(grade.points)}</span>
                    <span className="sr-only">
                      {t("homeAdmin.records.first", { points: num(grade.points) })}
                    </span>
                  </>
                )}
              </span>
            </div>
            <div className="flex flex-wrap items-baseline gap-x-8 text-small text-sub">
              <span className="min-w-0 break-words">
                {subject ?? t("homeAdmin.records.unknownSubject")}, {kindOf(grade)}
              </span>
              {events.length > 1 ? (
                <span className="rounded-sm bg-signal-tint px-6 text-micro font-semibold text-signal">
                  {t("homeAdmin.records.corrected")}
                </span>
              ) : null}
            </div>
            <p className="text-small text-sub">
              {last
                ? t("homeAdmin.records.by", {
                    name: last.actor_name ?? t("homeAdmin.records.unknownActor"),
                    role: t(`role.${last.actor_role}`),
                  })
                : t("homeAdmin.records.unknownActor")}
              {", "}
              {formatAgo(grade.updated_at, locale, nowMs)}
            </p>
            {last?.reason ? (
              <p className="text-small break-words">
                {t("homeAdmin.records.reason", { reason: last.reason })}
              </p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export function RecordsBlock() {
  const { t } = useLocale();
  const load = useHomeLoad<RecordRow[]>(async (api) => {
    const grades = await pageAll((limit, offset) => api.grades.list({ limit, offset }), 2000);
    const latest = [...grades]
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .slice(0, ROWS);
    return Promise.all(
      latest.map(async (grade) => {
        const [history, student, subject] = await Promise.all([
          api.grades.history(grade.id),
          api.students.get(grade.student_id).catch(() => null),
          api.structure.getSubject(grade.subject_id).catch(() => null),
        ]);
        return {
          grade,
          events: [...history.events].sort((a, b) => a.seq - b.seq),
          student: student?.full_name ?? null,
          subject: subject?.name ?? null,
        };
      }),
    );
  }, []);

  const open = (
    <Link to="/grades" className={buttonClass("quiet", "-my-8")}>
      {t("homeAdmin.records.open")}
    </Link>
  );
  const rows = load.data;
  return (
    <HomeBlock
      index={2}
      title={t("homeAdmin.records.title")}
      {...(rows && rows.length === 0 ? {} : { action: open })}
      state={rows && rows.length === 0 ? "empty" : load.state}
      onRetry={load.retry}
      skeleton={<RecordsSkeleton />}
      empty={{
        title: t("homeAdmin.records.emptyTitle"),
        text: t("homeAdmin.records.emptyText"),
        action: (
          <Link to="/grades" className={buttonClass("secondary")}>
            {t("homeAdmin.records.emptyAction")}
          </Link>
        ),
      }}
      className="lg:col-span-7"
    >
      {rows ? <RecordsList rows={rows} /> : null}
    </HomeBlock>
  );
}
