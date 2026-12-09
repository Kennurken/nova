import type { LessonOut, TermOut } from "@nova/api-client";
import { Link } from "@tanstack/react-router";
import { useLayoutEffect, useRef } from "react";
import { useLocale } from "../../../lib/i18n";
import { animate, staggerDelay } from "../../../lib/motion";
import { lessonsOn, minutesOf } from "../../../lib/roomStatus";
import { buttonClass } from "../../../ui/Button";
import { RoomPlate } from "../../../ui/RoomPlate";
import { HomeBlock } from "../HomeBlock";
import { currentTerm } from "../HomeHero";
import { useHomeEntrance } from "../entrance";
import { useHomeLoad, useToday } from "../useHomeLoad";
import { RowsSkeleton } from "./skeletons";

interface Loaded {
  term: TermOut | undefined;
  lessons: LessonOut[];
}

/** Rows rise in 40 ms apart, six at most, on the first visit only. */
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
        { duration: "enter", delay: 150 + staggerDelay(i), fill: "backwards" },
      ),
    );
    return () => running.forEach((a) => a?.cancel());
  }, [entrance, count]);
  return list;
}

function Rows({ lessons, nowMinutes }: { lessons: LessonOut[]; nowMinutes: number }) {
  const { t } = useLocale();
  const list = useRowsEntrance(lessons.length);
  return (
    <ol ref={list} className="grid">
      {lessons.map((lesson) => {
        const current =
          minutesOf(lesson.starts_at) <= nowMinutes && nowMinutes < minutesOf(lesson.ends_at);
        const past = minutesOf(lesson.ends_at) <= nowMinutes;
        return (
          <li
            key={lesson.id}
            className="grid grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-12 border-b border-line py-10 last:border-0"
          >
            <p
              className={
                past ? "text-small text-sub tabular-nums" : "text-small text-ink tabular-nums"
              }
            >
              <span className="sr-only">
                {t("homeStudent.at", { start: lesson.starts_at, end: lesson.ends_at })}
              </span>
              <span aria-hidden="true" className="grid">
                <span className="font-semibold">{lesson.starts_at}</span>
                <span className="text-sub">{lesson.ends_at}</span>
              </span>
            </p>
            <div className="min-w-0">
              <p className={past ? "break-words text-sub" : "font-semibold break-words text-ink"}>
                {lesson.subject.name}
              </p>
              <p className="flex flex-wrap items-center gap-x-8 gap-y-2 text-small text-sub">
                {current ? (
                  <span className="inline-flex items-center gap-6 font-semibold text-signal">
                    <span
                      aria-hidden="true"
                      className="size-8 rounded-full bg-signal motion-safe:animate-[nova-pulse_2s_ease-in-out_infinite]"
                    />
                    {t("homeStudent.nowBadge")}
                  </span>
                ) : null}
                <span className="min-w-0 break-words">
                  {t(`lessonType.${lesson.lesson_type}` as const)}
                </span>
              </p>
            </div>
            {lesson.room ? (
              <Link
                to="/map"
                search={{ room: lesson.room.id }}
                className="rounded-sm"
                aria-label={t("room.plate", { number: lesson.room.name })}
              >
                <RoomPlate number={lesson.room.name} current={current} />
              </Link>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

export function TodayBlock({ index, className }: { index: number; className: string }) {
  const { t } = useLocale();
  const today = useToday();
  const load = useHomeLoad(
    async (api): Promise<Loaded> => {
      const terms = await api.structure.listTerms({ on: today.iso });
      const term = currentTerm(terms);
      const lessons = term ? await api.structure.listLessons({ term_id: term.id }) : [];
      return { term, lessons };
    },
    [today.iso],
  );

  const todays = load.data?.term ? lessonsOn(load.data.lessons, load.data.term, today.iso) : [];
  const state = load.state === "ready" && todays.length === 0 ? "empty" : load.state;

  return (
    <HomeBlock
      index={index}
      title={t("homeStudent.todayTitle")}
      state={state}
      onRetry={load.retry}
      skeleton={<RowsSkeleton rows={3} />}
      empty={{
        title: t("homeStudent.todayEmptyTitle"),
        text: t("homeStudent.todayEmptyText"),
        action: (
          <Link to="/schedule" className={buttonClass("secondary")}>
            {t("homeStudent.openSchedule")}
          </Link>
        ),
      }}
      className={className}
    >
      <Rows lessons={todays} nowMinutes={today.nowMinutes} />
    </HomeBlock>
  );
}
