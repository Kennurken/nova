import { useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { cx } from "../../../lib/cx";
import { useLocale } from "../../../lib/i18n";
import { formatDayMonth } from "../../../lib/weeks";
import { buttonClass } from "../../../ui/Button";
import { Skeleton } from "../../../ui/States";
import { journalSearch } from "../../grades/links";
import {
  loadEntries,
  pluralForm,
  shortName,
  entryKey,
  entryTarget,
  type ChangeEntry,
} from "../batches";
import { HomeBlock } from "../HomeBlock";
import { useHomeLoad } from "../useHomeLoad";
import { formatAgo, pageAll } from "./data";
import { useStaggerRows } from "./useStaggerRows";

interface Names {
  students: ReadonlyMap<string, string>;
  subjects: ReadonlyMap<string, string>;
  groups: ReadonlyMap<string, string>;
}

interface Records {
  entries: ChangeEntry[];
  names: Names;
}

const GRADES_KEY = {
  one: "homeAdmin.records.gradesOne",
  few: "homeAdmin.records.gradesFew",
  many: "homeAdmin.records.gradesMany",
  other: "homeAdmin.records.gradesOther",
} as const;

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

function RecordsList({ entries, names }: Records) {
  const { t, locale } = useLocale();
  const list = useRef<HTMLUListElement>(null);
  useStaggerRows(list);
  const [nowMs] = useState(() => Date.now());
  const num = (n: number) => n.toLocaleString(locale);

  return (
    <ul ref={list} aria-label={t("homeAdmin.records.list")} className="divide-y divide-line">
      {entries.map((entry, i) => {
        const correction = entry.type === "correction";
        const { groupId, subjectId, termId, kind, heldOn } = entryTarget(entry);
        const what =
          kind === "class"
            ? t("homeAdmin.records.classKind", {
                date: heldOn ? formatDayMonth(heldOn, locale) : "",
              })
            : t(`homeAdmin.records.${kind}`);
        const where = [
          names.subjects.get(subjectId) ?? t("homeAdmin.records.unknownSubject"),
          names.groups.get(groupId),
          what,
        ]
          .filter(Boolean)
          .join(" \u00b7 ");
        const actor = correction ? entry.event : entry.actor;
        const who = shortName(actor?.actor_name) ?? t("homeAdmin.records.unknownActor");
        return (
          <li key={entryKey(entry)}>
            <Link
              to="/grades"
              search={journalSearch({
                group: groupId,
                subject: subjectId,
                term: termId,
                date: heldOn ?? undefined,
              })}
              className={cx(
                "grid gap-2 rounded-sm py-10 transition-colors duration-state hover:bg-paper",
                i === 0 && "pt-0",
              )}
            >
              <span className="flex items-baseline justify-between gap-12">
                <span className="min-w-0 break-words font-semibold">
                  {entry.type === "correction"
                    ? (names.students.get(entry.grade.student_id) ??
                      t("homeAdmin.records.unknownStudent"))
                    : t(GRADES_KEY[pluralForm(locale, entry.count)], { count: num(entry.count) })}
                </span>
                <span className="shrink-0 font-bold tabular-nums">
                  {entry.type === "correction" ? (
                    entry.was !== null && entry.was !== entry.now ? (
                      <>
                        <span aria-hidden="true">
                          {num(entry.was)} {"\u2192"} {num(entry.now)}
                        </span>
                        <span className="sr-only">
                          {t("homeAdmin.records.changed", {
                            from: num(entry.was),
                            to: num(entry.now),
                          })}
                        </span>
                      </>
                    ) : (
                      <>
                        <span aria-hidden="true">{num(entry.now)}</span>
                        <span className="sr-only">
                          {t("homeAdmin.records.first", { points: num(entry.now) })}
                        </span>
                      </>
                    )
                  ) : (
                    t("homeAdmin.records.average", { value: formatAverage(entry.average, locale) })
                  )}
                </span>
              </span>
              <span className="flex flex-wrap items-baseline gap-x-8 text-small text-sub">
                <span className="min-w-0 break-words">{where}</span>
                {correction ? (
                  <span className="rounded-sm bg-signal-tint px-6 text-micro font-semibold text-signal">
                    {t("homeAdmin.records.corrected")}
                  </span>
                ) : null}
              </span>
              <span className="text-small text-sub">
                {actor
                  ? t("homeAdmin.records.by", { name: who, role: t(`role.${actor.actor_role}`) })
                  : who}
                {", "}
                {formatAgo(entry.latestAt, locale, nowMs)}
              </span>
              {correction && entry.reason ? (
                <span className="text-small break-words">
                  {t("homeAdmin.records.reason", { reason: entry.reason })}
                </span>
              ) : null}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

const formatAverage = (n: number, locale: string) =>
  n.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function RecordsBlock() {
  const { t } = useLocale();
  const load = useHomeLoad<Records>(async (api) => {
    const grades = await pageAll((limit, offset) => api.grades.list({ limit, offset }), 2000);
    const entries = await loadEntries(api, grades);
    const studentIds = [
      ...new Set(entries.flatMap((e) => (e.type === "correction" ? [e.grade.student_id] : []))),
    ];
    const [groups, subjects, students] = await Promise.all([
      api.structure.listGroups(),
      api.structure.listSubjects(),
      Promise.all(studentIds.map((id) => api.students.get(id).catch(() => null))),
    ]);
    const names: Names = {
      groups: new Map(groups.map((g) => [g.id, g.code])),
      subjects: new Map(subjects.map((s) => [s.id, s.name])),
      students: new Map(
        students.flatMap((s) => (s?.full_name ? [[s.id, s.full_name] as const] : [])),
      ),
    };
    return { entries, names };
  }, []);

  const open = (
    <Link to="/grades" className={buttonClass("quiet", "-my-8")}>
      {t("homeAdmin.records.open")}
    </Link>
  );
  const rows = load.data?.entries;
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
      {load.data ? <RecordsList {...load.data} /> : null}
    </HomeBlock>
  );
}
