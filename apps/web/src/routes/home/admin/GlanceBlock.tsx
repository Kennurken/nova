import { Link } from "@tanstack/react-router";
import { buttonClass } from "../../../ui/Button";
import { cx } from "../../../lib/cx";
import { useLocale } from "../../../lib/i18n";
import { Skeleton } from "../../../ui/States";
import { CountUp } from "../CountUp";
import { HomeBlock } from "../HomeBlock";
import { useHomeLoad, useToday } from "../useHomeLoad";
import { loadTermLessons, pageAll } from "./data";

interface Glance {
  groups: number;
  students: number;
  teachers: number;
  rooms: number;
}

type Destination = "/students" | "/schedule" | "/map";

const tileClass = cx(
  "group block rounded-md border border-line bg-surface p-12 text-ink no-underline",
  "transition-[translate,box-shadow,scale] duration-state ease-out",
  "hover:-translate-y-[2px] hover:shadow-glow active:scale-97 active:duration-press",
);

function Tile({
  to,
  label,
  value,
  hint,
}: {
  to: Destination;
  label: string;
  value: number;
  hint?: string;
}) {
  const { t } = useLocale();
  return (
    <li className="min-w-0">
      <Link
        to={to}
        aria-label={`${t("homeAdmin.glance.open", { name: label })}: ${value}`}
        className={tileClass}
      >
        <span className="block text-small text-sub">{label}</span>
        <span className="mt-4 block text-headline font-extrabold" aria-hidden="true">
          <CountUp value={value} />
        </span>
        {hint ? (
          <span className="mt-2 block text-micro text-sub" aria-hidden="true">
            {hint}
          </span>
        ) : null}
      </Link>
    </li>
  );
}

function GlanceSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-12" aria-hidden="true">
      {Array.from({ length: 4 }, (_, i) => (
        <Skeleton key={i} className="h-[88px]" />
      ))}
    </div>
  );
}

export function GlanceBlock() {
  const { t } = useLocale();
  const today = useToday();
  const load = useHomeLoad<Glance>(
    async (api) => {
      const [{ lessons }, groups, students, rooms] = await Promise.all([
        loadTermLessons(api, today.iso),
        pageAll((limit, offset) => api.structure.listGroups({ limit, offset })),
        pageAll((limit, offset) => api.students.search({ limit, offset })),
        pageAll((limit, offset) => api.structure.listRooms({ limit, offset })),
      ]);
      return {
        groups: groups.length,
        students: students.length,
        teachers: new Set(lessons.map((l) => l.teacher.id)).size,
        rooms: rooms.length,
      };
    },
    [today.iso],
  );

  const data = load.data;
  const nothing = data && data.groups + data.students + data.rooms === 0;
  return (
    <HomeBlock
      index={1}
      tone="tile"
      title={t("homeAdmin.glance.title")}
      state={nothing ? "empty" : load.state}
      onRetry={load.retry}
      skeleton={<GlanceSkeleton />}
      empty={{
        title: t("homeAdmin.glance.emptyTitle"),
        text: t("homeAdmin.glance.emptyText"),
        action: (
          <Link to="/schedule" className={buttonClass("secondary")}>
            {t("homeAdmin.glance.emptyAction")}
          </Link>
        ),
      }}
      className="lg:col-span-5"
    >
      {data ? (
        <ul className="grid grid-cols-2 gap-12">
          <Tile to="/students" label={t("homeAdmin.glance.groups")} value={data.groups} />
          <Tile to="/students" label={t("homeAdmin.glance.students")} value={data.students} />
          <Tile
            to="/schedule"
            label={t("homeAdmin.glance.teachers")}
            value={data.teachers}
            hint={t("homeAdmin.glance.teachersHint")}
          />
          <Tile to="/map" label={t("homeAdmin.glance.rooms")} value={data.rooms} />
        </ul>
      ) : null}
    </HomeBlock>
  );
}
