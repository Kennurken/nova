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
import { loadEntries, pluralForm, shortName, type ChangeEntry } from "../batches";
import { loadCurated, relativeTime } from "./data";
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

const GRADES_KEY = {
  one: "homeCurator.changes.gradesOne",
  few: "homeCurator.changes.gradesFew",
  many: "homeCurator.changes.gradesMany",
  other: "homeCurator.changes.gradesOther",
} as const;

interface Names {
  students: ReadonlyMap<string, string>;
  subjects: ReadonlyMap<string, string>;
  groups: ReadonlyMap<string, string>;
}

const formatAverage = (n: number, locale: string) =>
  n.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function entryTarget(entry: ChangeEntry) {
  if (entry.type === "correction") {
    const g = entry.grade;
    return { group: g.group_id, subject: g.subject_id, term: g.term_id, date: g.held_on };
  }
  return {
    group: entry.groupId,
    subject: entry.subjectId,
    term: entry.termId,
    date: entry.heldOn,
  };
}

function Row({ entry, names, nowMs }: { entry: ChangeEntry; names: Names; nowMs: number }) {
  const { t, locale } = useLocale();
  const target = entryTarget(entry);
  const gradeKind = entry.type === "correction" ? entry.grade.kind : entry.gradeKind;
  const what =
    gradeKind === "class" && target.date
      ? t("homeCurator.changes.classOn", { date: formatDayMonth(target.date, locale) })
      : t(`homeCurator.kind.${gradeKind === "class" ? "exam" : gradeKind}`);
  const actor = entry.type === "correction" ? entry.event : entry.actor;
  const actorName = shortName(actor?.actor_name) ?? t("homeCurator.changes.unknownActor");
  const where = [names.subjects.get(target.subject), names.groups.get(target.group), what]
    .filter(Boolean)
    .join(" \u00b7 ");
  const num = (n: number) => n.toLocaleString(locale);
  return (
    <li>
      <Link
        to="/grades"
        search={journalSearch({
          group: target.group,
          subject: target.subject,
          term: target.term,
          date: target.date ?? undefined,
        })}
        className="grid gap-4 rounded-sm px-8 py-8 transition-colors duration-state hover:bg-paper stack:grid-cols-[minmax(0,1fr)_auto_minmax(0,14rem)] stack:items-center stack:gap-16"
      >
        <span className="min-w-0">
          <span className="block break-words text-table font-semibold">
            {entry.type === "correction"
              ? (names.students.get(entry.grade.student_id) ?? "")
              : t(GRADES_KEY[pluralForm(locale, entry.count)], { count: num(entry.count) })}
          </span>
          <span className="block break-words text-small text-sub">{where}</span>
          {entry.type === "correction" && entry.reason ? (
            <span className="block break-words text-small text-sub">
              {t("homeCurator.changes.reason", { reason: entry.reason })}
            </span>
          ) : null}
        </span>
        <span className="flex flex-wrap items-center gap-8 text-table font-semibold tabular-nums">
          {entry.type === "correction" ? (
            <>
              {entry.was !== null && entry.was !== entry.now ? (
                <>
                  <span className="sr-only">
                    {t("homeCurator.changes.was", { old: entry.was, new: entry.now })}
                  </span>
                  <span aria-hidden="true">
                    {entry.was} {"\u2192"} {entry.now}
                  </span>
                </>
              ) : (
                <>
                  <span className="sr-only">
                    {t("homeCurator.changes.points", { points: entry.now })}
                  </span>
                  <span aria-hidden="true">{entry.now}</span>
                </>
              )}
              <span className="rounded-sm bg-signal-tint px-6 py-4 text-micro font-semibold text-signal">
                {t("homeCurator.changes.corrected")}
              </span>
            </>
          ) : (
            <span>
              {t("homeCurator.changes.average", { value: formatAverage(entry.average, locale) })}
            </span>
          )}
        </span>
        <span className="min-w-0 text-small text-sub stack:text-right">
          <span className="block break-words">{actorName}</span>
          <span className="block">{relativeTime(entry.latestAt, nowMs, locale)}</span>
        </span>
      </Link>
    </li>
  );
}

/** The latest grade batches and corrections across the curated groups, with who and when. */
export function ChangesBlock({ index, className }: { index: number; className: string }) {
  const { t } = useLocale();
  const { me } = useAuth();
  const { iso } = useToday();
  const list = useRef<HTMLUListElement>(null);
  useRowsEntrance(list);
  const meId = me?.id ?? "";
  const load = useHomeLoad(
    async (api): Promise<{ entries: ChangeEntry[]; names: Names; at: number }> => {
      const { groups, term } = await loadCurated(api, meId, iso);
      const empty = { students: new Map(), subjects: new Map(), groups: new Map() };
      if (!term || groups.length === 0) return { entries: [], names: empty, at: Date.now() };
      const [perGroup, rosters, subjects] = await Promise.all([
        Promise.all(groups.map((g) => api.grades.list({ group_id: g.id, term_id: term.id }))),
        Promise.all(groups.map((g) => api.students.search({ group_id: g.id }))),
        api.structure.listSubjects(),
      ]);
      const entries = await loadEntries(api, perGroup.flat());
      const names: Names = {
        students: new Map(rosters.flat().map((s) => [s.id, s.full_name ?? s.login])),
        subjects: new Map(subjects.map((s) => [s.id, s.name])),
        groups: new Map(groups.map((g) => [g.id, g.code])),
      };
      return { entries, names, at: Date.now() };
    },
    [meId, iso],
  );

  const data = load.data;
  const state = load.state === "ready" && load.data?.entries.length === 0 ? "empty" : load.state;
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
        {data?.entries.map((entry) => (
          <Row
            key={entry.type === "correction" ? entry.grade.id : (entry.gradeIds[0] ?? "")}
            entry={entry}
            names={data.names}
            nowMs={data.at}
          />
        ))}
      </ul>
    </HomeBlock>
  );
}
