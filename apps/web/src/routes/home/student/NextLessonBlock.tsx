import type { LessonOut, RoomOut, TermOut } from "@nova/api-client";
import { Link } from "@tanstack/react-router";
import { useLayoutEffect, useRef } from "react";
import { useLocale } from "../../../lib/i18n";
import { animate } from "../../../lib/motion";
import {
  floorOf,
  lessonsOn,
  minutesOf,
  roomClasses,
  roomNow,
  type RoomClass,
} from "../../../lib/roomStatus";
import { formatDayMonth } from "../../../lib/weeks";
import { buttonClass } from "../../../ui/Button";
import { RoomPlate } from "../../../ui/RoomPlate";
import { StatusChip } from "../../../ui/StatusChip";
import { FloorPlan, floorLayout } from "../../map/FloorPlan";
import { shortName } from "../../schedule/Schedule";
import { HomeBlock } from "../HomeBlock";
import { currentTerm } from "../HomeHero";
import { useHomeEntrance } from "../entrance";
import { useHomeLoad, useToday } from "../useHomeLoad";
import { minutesLeft, minutesUntil, nextLesson, type NextLesson } from "./lessons";
import { PlanSkeleton } from "./skeletons";

/** The route draws in this long, then the door plate switches on. */
const ROUTE_MS = 1000;
const ROUTE_DELAY_MS = 250;

interface Loaded {
  term: TermOut | undefined;
  lessons: LessonOut[];
  rooms: RoomOut[];
  /** Everyone's classes: the floor's other rooms are taken by other groups. */
  classes: RoomClass[];
}

/** Way along the corridor from the stairs to the door of room `index` of `count`. */
export function routePath(count: number, index: number) {
  const layout = floorLayout(count);
  const door = layout.room(index);
  const mid = layout.corridorY + layout.corridorH / 2;
  const startX = layout.pad + 96 + 14;
  const doorX = door.x + door.w / 2;
  const doorY = door.top ? layout.corridorY - 10 : layout.corridorY + layout.corridorH + 10;
  return { d: `M ${startX} ${mid} H ${doorX} V ${doorY}`, start: { x: startX, y: mid } };
}

const WEEKDAY_KEYS = [
  "weekdayLong.1",
  "weekdayLong.2",
  "weekdayLong.3",
  "weekdayLong.4",
  "weekdayLong.5",
  "weekdayLong.6",
  "weekdayLong.7",
] as const;

type Translate = ReturnType<typeof useLocale>["t"];

function countdownOf(next: NextLesson, nowMinutes: number, t: Translate, locale: string): string {
  const { lesson } = next;
  if (next.offset === 0 && next.current) {
    return t("homeStudent.nowLeft", { minutes: minutesLeft(lesson, nowMinutes) });
  }
  if (next.offset === 0) {
    const left = minutesUntil(lesson, nowMinutes);
    const hours = Math.floor(left / 60);
    const minutes = left % 60;
    if (hours === 0) return t("homeStudent.inMinutes", { minutes });
    if (minutes === 0) return t("homeStudent.inHoursOnly", { hours });
    return t("homeStudent.inHours", { hours, minutes });
  }
  if (next.offset === 1) return t("homeStudent.tomorrow", { time: lesson.starts_at });
  return t("homeStudent.onDay", {
    day: t(WEEKDAY_KEYS[lesson.weekday - 1] ?? "weekdayLong.1"),
    date: formatDayMonth(next.date, locale),
    time: lesson.starts_at,
  });
}

/** The route draws, then the plate switches on. The markup is the end state; this only plays on entrance. */
function useRouteMoment(enabled: boolean, key: string) {
  const route = useRef<SVGPathElement>(null);
  const plate = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!enabled) return;
    const running = [
      route.current &&
        animate(route.current, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], {
          duration: ROUTE_MS,
          easing: "inOut",
          delay: ROUTE_DELAY_MS,
          fill: "backwards",
        }),
      plate.current &&
        animate(
          plate.current,
          [
            { opacity: 0, scale: 0.96 },
            { opacity: 1, scale: 1 },
          ],
          { duration: "enter", delay: ROUTE_DELAY_MS + ROUTE_MS - 120, fill: "backwards" },
        ),
    ];
    return () => running.forEach((a) => a?.cancel());
  }, [enabled, key]);
  return { route, plate };
}

function Ready({ data, today }: { data: Loaded; today: ReturnType<typeof useToday> }) {
  const { t, locale } = useLocale();
  const entrance = useHomeEntrance();
  const next = data.term ? nextLesson(data.lessons, data.term, today.iso, today.nowMinutes) : null;
  const lesson = next?.lesson;
  const room = lesson?.room ? data.rooms.find((r) => r.id === lesson.room?.id) : undefined;

  const floor = room ? floorOf(room.name) : 0;
  const floorRooms = room
    ? data.rooms
        .filter((r) => r.building_id === room.building_id && floorOf(r.name) === floor)
        .sort((a, b) => a.name.localeCompare(b.name, locale, { numeric: true }))
    : [];
  const index = room ? floorRooms.findIndex((r) => r.id === room.id) : -1;
  const { route, plate } = useRouteMoment(entrance && index >= 0, lesson?.id ?? "");

  if (!next || !lesson || !data.term) return null;
  const plan = index >= 0 ? routePath(floorRooms.length, index) : null;

  // The picture shows the floor at the time of the lesson: now if it is today, its start otherwise.
  const at = next.offset === 0 ? today.nowMinutes : minutesOf(lesson.starts_at);
  const todays = lessonsOn(data.classes, data.term, next.date);
  const statusOf = (roomId: string) => roomNow(roomId, todays, at);
  const here = room ? statusOf(room.id) : null;

  return (
    <div className="grid gap-16 stack:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] stack:items-center">
      <div className="grid min-w-0 gap-12">
        <div className="grid gap-4">
          {next.current ? (
            <p className="flex items-center gap-8 text-small font-semibold text-on-grad">
              <span
                aria-hidden="true"
                className="size-8 rounded-full bg-current motion-safe:animate-[nova-pulse_2s_ease-in-out_infinite]"
              />
              {t("homeStudent.now")}
            </p>
          ) : null}
          <p className="text-login-title font-extrabold tabular-nums text-on-grad">
            {lesson.starts_at}
            <span className="text-on-grad-sub">{`-${lesson.ends_at}`}</span>
          </p>
          <p className="text-lead font-semibold text-on-grad">
            {countdownOf(next, today.nowMinutes, t, locale)}
          </p>
        </div>
        <div className="grid min-w-0 gap-2">
          <p className="text-section-title font-bold break-words text-on-grad">
            {lesson.subject.name}
          </p>
          <p className="text-body break-words text-on-grad-sub">
            {t(`lessonType.${lesson.lesson_type}` as const)}, {lesson.group.code}
          </p>
          <p className="text-body break-words text-on-grad-sub">
            {t("homeStudent.teacher", { name: shortName(lesson.teacher.full_name ?? "") })}
          </p>
          <p className="text-body break-words text-on-grad-sub">
            {room && lesson.room
              ? t("homeStudent.place", { building: lesson.room.building_name, floor })
              : t("homeStudent.noRoom")}
          </p>
        </div>
        {lesson.room ? (
          <div className="flex flex-wrap gap-12">
            <Link to="/map" search={{ room: lesson.room.id }} className={buttonClass("secondary")}>
              {t("homeStudent.openMap")}
            </Link>
          </div>
        ) : null}
      </div>
      {plan && room && here ? (
        <figure className="grid min-w-0 gap-8 rounded-md bg-surface p-8 text-ink">
          <div className="flex items-center gap-12">
            <span ref={plate} className="inline-flex shrink-0">
              <RoomPlate number={room.name} size="lg" current={next.current} />
            </span>
            {/* "Busy until" only means something right now; on another day it is the lesson itself. */}
            {next.offset === 0 ? (
              <StatusChip status={here.status} {...(here.until ? { until: here.until } : {})} />
            ) : null}
          </div>
          <FloorPlan
            title={t("homeStudent.planLabel", {
              floor,
              building: lesson.room?.building_name ?? "",
            })}
            rooms={floorRooms}
            statusOf={statusOf}
            selectedId={room.id}
          >
            <path
              ref={route}
              d={plan.d}
              pathLength={1}
              strokeDasharray="1"
              fill="none"
              strokeWidth={6}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="stroke-signal"
            />
            <circle cx={plan.start.x} cy={plan.start.y} r={10} className="fill-signal" />
          </FloorPlan>
        </figure>
      ) : null}
    </div>
  );
}

export function NextLessonBlock({ index, className }: { index: number; className: string }) {
  const { t } = useLocale();
  const today = useToday();
  const load = useHomeLoad(
    async (api): Promise<Loaded> => {
      const [terms, rooms] = await Promise.all([
        api.structure.listTerms({ on: today.iso }),
        api.structure.listRooms(),
      ]);
      const term = currentTerm(terms);
      const [lessons, slots] = term
        ? await Promise.all([
            api.structure.listLessons({ term_id: term.id }),
            api.structure.listRoomOccupancy({ term_id: term.id }),
          ])
        : [[], []];
      return { term, lessons, rooms, classes: roomClasses(slots, lessons) };
    },
    [today.iso],
  );

  const next =
    load.data?.term && nextLesson(load.data.lessons, load.data.term, today.iso, today.nowMinutes);
  const state = load.state === "ready" && !next ? "empty" : load.state;

  return (
    <HomeBlock
      index={index}
      title={t("homeStudent.nextTitle")}
      tone="hero"
      state={state}
      onRetry={load.retry}
      skeleton={<PlanSkeleton />}
      empty={{
        title: t("homeStudent.nextEmptyTitle"),
        text: t("homeStudent.nextEmptyText"),
        action: (
          <Link to="/schedule" className={buttonClass("secondary")}>
            {t("homeStudent.openSchedule")}
          </Link>
        ),
      }}
      className={className}
    >
      {load.data ? <Ready data={load.data} today={today} /> : null}
    </HomeBlock>
  );
}
