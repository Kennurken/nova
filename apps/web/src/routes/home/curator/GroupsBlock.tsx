import { Link } from "@tanstack/react-router";
import { journalSearch } from "../../grades/links";
import { studentsSearch } from "../../students/links";
import { useRef } from "react";
import type { GroupOut } from "@nova/api-client";
import { useLocale } from "../../../lib/i18n";
import { useAuth } from "../../../lib/useAuth";
import { buttonClass } from "../../../ui/Button";
import { Skeleton } from "../../../ui/States";
import { CountUp } from "../CountUp";
import { HomeBlock } from "../HomeBlock";
import { useHomeLoad, useToday } from "../useHomeLoad";
import { averageOf, courseOf, loadCurated } from "./data";
import { FillBar, useRowsEntrance } from "./Stagger";

interface GroupStat {
  group: GroupOut;
  students: number;
  average: number | null;
  course: number | null;
}

function Skeletons() {
  return (
    <div className="grid gap-12">
      {[0, 1].map((i) => (
        <div key={i} className="grid gap-10 rounded-md border border-line p-12">
          <Skeleton className="h-16 w-1/3" />
          <div className="flex gap-24">
            <Skeleton className="h-32 w-1/4" />
            <Skeleton className="h-32 w-1/4" />
          </div>
          <Skeleton className="h-6 w-full" />
        </div>
      ))}
    </div>
  );
}

const oneDecimal = (locale: string) => (n: number) =>
  n.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function GroupCard({ stat }: { stat: GroupStat }) {
  const { t, locale } = useLocale();
  const { group, students, average, course } = stat;
  return (
    <li className="relative overflow-hidden rounded-md border border-line bg-grad-tile p-12 transition-[translate,box-shadow] duration-state ease-out hover:-translate-y-[2px] hover:shadow-glow">
      <span aria-hidden="true" className="absolute inset-x-0 top-0 h-[3px] bg-grad-accent" />
      <div className="flex flex-wrap items-baseline justify-between gap-x-12 gap-y-4">
        <h3 className="text-body font-bold" translate="no">
          {group.code}
        </h3>
        {course ? (
          <p className="text-small text-sub">{t("homeCurator.groups.course", { course })}</p>
        ) : null}
      </div>
      <dl className="mt-12 grid grid-cols-2 gap-12">
        <div>
          <dt className="text-small text-sub">{t("homeCurator.groups.students")}</dt>
          <dd className="text-page-title font-bold">
            <CountUp value={students} />
          </dd>
        </div>
        <div>
          <dt className="text-small text-sub">{t("homeCurator.groups.average")}</dt>
          <dd className="text-page-title font-bold">
            {average === null ? (
              <span className="text-body font-medium text-sub">
                {t("homeCurator.groups.noGrades")}
              </span>
            ) : (
              <CountUp value={average} format={oneDecimal(locale)} />
            )}
          </dd>
        </div>
      </dl>
      {average !== null ? <FillBar share={average / 100} className="mt-12" /> : null}
      <div className="mt-12 flex flex-wrap gap-8">
        <Link
          to="/grades"
          search={journalSearch({ group: group.id })}
          aria-label={t("homeCurator.groups.journalLabel", { group: group.code })}
          className={buttonClass("secondary")}
        >
          {t("homeCurator.groups.journal")}
        </Link>
        <Link
          to="/students"
          search={studentsSearch({ group: group.id })}
          aria-label={t("homeCurator.groups.rosterLabel", { group: group.code })}
          className={buttonClass("secondary")}
        >
          {t("homeCurator.groups.roster")}
        </Link>
      </div>
    </li>
  );
}

/** One compact card per curated group: students, the term average, the way to the journal and the roster. */
export function GroupsBlock({ index, className }: { index: number; className: string }) {
  const { t } = useLocale();
  const { me } = useAuth();
  const { iso } = useToday();
  const list = useRef<HTMLUListElement>(null);
  useRowsEntrance(list);
  const meId = me?.id ?? "";
  const load = useHomeLoad(
    async (api): Promise<GroupStat[]> => {
      const { groups, term } = await loadCurated(api, meId, iso);
      return Promise.all(
        groups.map(async (group) => {
          const [roster, grades] = await Promise.all([
            api.students.search({ group_id: group.id }),
            term ? api.grades.list({ group_id: group.id, term_id: term.id }) : Promise.resolve([]),
          ]);
          return {
            group,
            students: roster.length,
            average: averageOf(grades),
            course: courseOf(group.code, term),
          };
        }),
      );
    },
    [meId, iso],
  );

  const state = load.state === "ready" && load.data?.length === 0 ? "empty" : load.state;
  return (
    <HomeBlock
      index={index}
      title={t("homeCurator.groups.title")}
      state={state}
      onRetry={load.retry}
      skeleton={<Skeletons />}
      empty={{
        title: t("homeCurator.groups.emptyTitle"),
        text: t("homeCurator.groups.emptyText"),
        action: (
          <Link to="/students" className={buttonClass("secondary")}>
            {t("homeCurator.groups.emptyAction")}
          </Link>
        ),
      }}
      className={className}
    >
      <ul ref={list} className="grid gap-12">
        {load.data?.map((stat) => (
          <GroupCard key={stat.group.id} stat={stat} />
        ))}
      </ul>
    </HomeBlock>
  );
}
