import { useLayoutEffect, useMemo, useRef } from "react";
import { Link } from "@tanstack/react-router";
import { useLocale } from "../../../lib/i18n";
import { animate } from "../../../lib/motion";
import { lessonsOn, roomNow } from "../../../lib/roomStatus";
import { buttonClass } from "../../../ui/Button";
import { StatusBusyIcon, StatusFreeIcon, StatusSoonIcon } from "../../../ui/icons";
import { Skeleton } from "../../../ui/States";
import { CountUp } from "../CountUp";
import { useHomeEntrance } from "../entrance";
import { HomeBlock } from "../HomeBlock";
import { useHomeLoad, useToday } from "../useHomeLoad";
import { loadTermLessons, pageAll } from "./data";

interface Occupancy {
  busy: number;
  soon: number;
  free: number;
  lessonsToday: number;
}

function RoomsSkeleton() {
  return (
    <div className="grid gap-12" aria-hidden="true">
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-24" />
      <Skeleton className="h-24" />
      <Skeleton className="h-24" />
    </div>
  );
}

const segments = [
  { key: "busy", fill: "bg-busy", Icon: StatusBusyIcon, iconClass: "text-busy" },
  { key: "soon", fill: "bg-soon", Icon: StatusSoonIcon, iconClass: "text-soon" },
  { key: "free", fill: "bg-free", Icon: StatusFreeIcon, iconClass: "text-free" },
] as const;

function OccupancyView({ data }: { data: Occupancy }) {
  const { t } = useLocale();
  const entrance = useHomeEntrance();
  const bar = useRef<HTMLDivElement>(null);
  const total = data.busy + data.soon + data.free;

  // The bar grows from its left edge, once.
  useLayoutEffect(() => {
    if (!entrance || !bar.current) return;
    const run = animate(bar.current, [{ scale: "0 1" }, { scale: "1 1" }], {
      duration: 600,
      delay: 300,
    });
    return () => run?.cancel();
  }, [entrance]);

  return (
    <div>
      <div
        ref={bar}
        role="img"
        aria-label={t("homeAdmin.rooms.bar", {
          busy: data.busy,
          soon: data.soon,
          free: data.free,
        })}
        className="flex h-12 origin-left gap-2 overflow-hidden rounded-full"
      >
        {segments.map(({ key, fill }) =>
          data[key] > 0 ? (
            <span key={key} className={fill} style={{ flexGrow: data[key] }} />
          ) : null,
        )}
      </div>
      <ul className="mt-16 grid gap-8">
        {segments.map(({ key, Icon, iconClass }) => (
          <li key={key} className="flex items-center gap-10">
            <Icon className={`size-16 shrink-0 ${iconClass}`} aria-hidden="true" />
            <span className="min-w-0 flex-1 text-body">{t(`homeAdmin.rooms.${key}`)}</span>
            <span className="text-section-title font-bold">
              <CountUp value={data[key]} />
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-12 text-small text-sub">
        {data.lessonsToday === 0
          ? t("homeAdmin.rooms.noLessons")
          : t("homeAdmin.rooms.total", { count: total })}
      </p>
    </div>
  );
}

export function RoomsBlock() {
  const { t } = useLocale();
  const today = useToday();
  // Loaded once per day; the clock only moves the result, it never reloads the block.
  const load = useHomeLoad(
    async (api) => {
      const [{ term, lessons }, rooms] = await Promise.all([
        loadTermLessons(api, today.iso),
        pageAll((limit, offset) => api.structure.listRooms({ limit, offset })),
      ]);
      return { todays: term ? lessonsOn(lessons, term, today.iso) : [], rooms };
    },
    [today.iso],
  );

  const data = useMemo<Occupancy | undefined>(() => {
    if (!load.data) return undefined;
    const { todays, rooms } = load.data;
    const result: Occupancy = { busy: 0, soon: 0, free: 0, lessonsToday: todays.length };
    for (const room of rooms) result[roomNow(room.id, todays, today.nowMinutes).status] += 1;
    return result;
  }, [load.data, today.nowMinutes]);

  const empty = data && data.busy + data.soon + data.free === 0;
  return (
    <HomeBlock
      index={3}
      title={t("homeAdmin.rooms.title")}
      {...(empty
        ? {}
        : {
            action: (
              <Link to="/map" className={buttonClass("quiet", "-my-8")}>
                {t("homeAdmin.rooms.map")}
              </Link>
            ),
          })}
      state={empty ? "empty" : load.state}
      onRetry={load.retry}
      skeleton={<RoomsSkeleton />}
      empty={{
        title: t("homeAdmin.rooms.emptyTitle"),
        text: t("homeAdmin.rooms.emptyText"),
        action: (
          <Link to="/map" className={buttonClass("secondary")}>
            {t("homeAdmin.rooms.emptyAction")}
          </Link>
        ),
      }}
      className="lg:col-span-5"
    >
      {data ? <OccupancyView data={data} /> : null}
    </HomeBlock>
  );
}
