import type { LessonOut, TermOut } from "@nova/api-client";
import { Link } from "@tanstack/react-router";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { structureApi } from "../../lib/authStore";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { animate, staggerDelay } from "../../lib/motion";
import { useAuth } from "../../lib/useAuth";
import { addDaysIso, educationWeek, formatDayMonth, todayIso, weekStart } from "../../lib/weeks";
import { Button } from "../../ui/Button";
import { LessonTypeIcon } from "../../ui/icons";
import { PageHeader } from "../../ui/PageHeader";
import { RoomPlate } from "../../ui/RoomPlate";
import { Select } from "../../ui/Select";
import { WeekSkeleton } from "../../ui/PageSkeletons";
import { EmptyState, ErrorState } from "../../ui/States";
import {
  lessonGaps,
  lessonProgress,
  msToNextMinute,
  todayStatuses,
  type LessonGap,
  type LessonStatus,
} from "./lessonStatus";
import type { ScheduleSearch } from "./links";
import { MyBookings } from "./MyBookings";

/** How far the week's columns travel when the week changes, px. */
const WEEK_SHIFT = 16;

const ALL = "";

const WEEKDAY_KEYS = [
  "weekdayLong.1",
  "weekdayLong.2",
  "weekdayLong.3",
  "weekdayLong.4",
  "weekdayLong.5",
  "weekdayLong.6",
  "weekdayLong.7",
] as const;

function nowMinutes(): number {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
}

/** "Абенов Ерлан Маратович" → "Абенов Е. М." — a timetable cell has no room for the full name. */
export function shortName(fullName: string): string {
  const [surname, ...rest] = fullName.trim().split(/\s+/);
  if (!surname || rest.length === 0) return fullName;
  return `${surname} ${rest.map((part) => `${part.charAt(0)}.`).join(" ")}`;
}

interface Day {
  weekday: number;
  date: string;
  lessons: LessonOut[];
}

/**
 * The timetable of a group for one education week (DEMO-U9): the week's number and
 * parity from the term, lessons of odd/even weeks only in their weeks, today and the
 * class happening right now marked, each room a door plate that opens the map.
 */
export interface ScheduleProps {
  /** Selection from the URL (`/schedule?group=..&week=..`), read once on mount. */
  initial?: ScheduleSearch;
  /** Called with the current group and week whenever they settle, to write them to the URL. */
  onSelectionChange?: (selection: ScheduleSearch) => void;
}

export function Schedule({ initial, onSelectionChange }: ScheduleProps = {}) {
  const { t, locale } = useLocale();
  const [seed] = useState<ScheduleSearch>(initial ?? {});
  const { me } = useAuth();
  const isTeacher = me?.kind === "user" && me.role === "teacher";

  const [terms, setTerms] = useState<TermOut[] | null>(null);
  const [lessons, setLessons] = useState<LessonOut[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [groupChoice, setGroupId] = useState<string | null>(seed.group ?? null);
  const today = todayIso();
  const [monday, setMonday] = useState(() => weekStart(today));
  const [now, setNow] = useState(nowMinutes);

  // "On now" and "in 20 min" move on the minute, not a minute after the page opened.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      setNow(nowMinutes());
      timer = setTimeout(tick, msToNextMinute(new Date()));
    };
    timer = setTimeout(tick, msToNextMinute(new Date()));
    return () => clearTimeout(timer);
  }, []);

  // Names come back in the interface language where the API translates them (the demo
  // does), so a language switch loads them again; the chosen week stays.
  const placed = useRef(false);
  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const allTerms = await structureApi.listTerms({ on: today });
        const term = allTerms.find((candidate) => candidate.week !== null) ?? allTerms[0];
        const result = term ? await structureApi.listLessons({ term_id: term.id }) : [];
        if (cancelled) return;
        setFailed(false);
        setTerms(allTerms);
        setLessons(result);
        if (placed.current) return;
        placed.current = true;
        if (term && term.week === null) setMonday(weekStart(term.starts_on));
        // A linked week number counts from the term's first Monday; one past the end is ignored.
        if (term && seed.week) {
          const linked = addDaysIso(weekStart(term.starts_on), (seed.week - 1) * 7);
          if (linked <= term.ends_on) setMonday(linked);
        }
      } catch {
        if (!cancelled) setFailed(true);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [today, reloadTick, seed.week, locale]);

  const term = terms?.find((candidate) => candidate.week !== null) ?? terms?.[0];

  const groups = useMemo(() => {
    const byId = new Map<string, string>();
    for (const lesson of lessons ?? []) byId.set(lesson.group.id, lesson.group.code);
    return [...byId.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [lessons]);

  // A curator or the dean's office sees several groups: start with the first one, since
  // a week of every group at once is three timetables on top of each other. A teacher's
  // own lessons are one timetable, so they start with all of them.
  // A linked group that isn't in this person's timetable falls back to the default.
  const knownChoice =
    groupChoice !== null &&
    (groupChoice === ALL ? isTeacher : groups.some(([id]) => id === groupChoice))
      ? groupChoice
      : null;
  const groupId = knownChoice ?? (isTeacher ? ALL : (groups[0]?.[0] ?? ALL));

  const week = useMemo(() => {
    if (!term) return null;
    const probe = monday < term.starts_on ? term.starts_on : monday;
    return educationWeek(term.starts_on, term.ends_on, probe);
  }, [term, monday]);

  const days: Day[] = useMemo(() => {
    const result: Day[] = [];
    for (let weekday = 1; weekday <= 6; weekday++) {
      const date = addDaysIso(monday, weekday - 1);
      const dayLessons = (lessons ?? [])
        .filter((l) => l.weekday === weekday)
        .filter((l) => groupId === ALL || l.group.id === groupId)
        .filter((l) => !!week && (l.week_parity === "all" || l.week_parity === week.parity))
        .filter(() => !!term && date >= term.starts_on && date <= term.ends_on)
        .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
      if (dayLessons.length > 0 || weekday <= 5)
        result.push({ weekday, date, lessons: dayLessons });
    }
    return result;
  }, [lessons, groupId, monday, week, term]);

  const weekNo = week?.number;
  const loaded = !!terms && !!lessons;
  useEffect(() => {
    if (!loaded || !onSelectionChange) return;
    const next: ScheduleSearch = {};
    if (groupId !== ALL) next.group = groupId;
    if (weekNo !== undefined && monday !== weekStart(today)) next.week = weekNo;
    onSelectionChange(next);
  }, [loaded, groupId, weekNo, monday, today, onSelectionChange]);

  const isCurrentWeek = monday === weekStart(today);
  const canGoBack = !!term && monday > weekStart(term.starts_on);
  const canGoForward = !!term && addDaysIso(monday, 7) <= term.ends_on;
  const sunday = addDaysIso(monday, 6);

  // Week switch: the columns arrive from the side the person moved toward (FE7).
  const direction = useRef(0);
  const goToWeek = (next: string) => {
    direction.current = Math.sign(next.localeCompare(monday));
    setMonday(next);
  };
  const daysRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLOListElement>(null);
  const weekMotion = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    const shift = direction.current * WEEK_SHIFT;
    direction.current = 0;
    if (shift === 0 || !daysRef.current) return;
    // Clicking through weeks fast: the new week replaces the half-played one.
    weekMotion.current?.cancel();
    weekMotion.current = animate(
      daysRef.current,
      [
        { transform: `translateX(${shift}px)`, opacity: 0 },
        { transform: "none", opacity: 1 },
      ],
      { duration: "route" },
    );
  }, [monday]);

  // The timetable opens once as a wave: day after day, class after class. Later changes of the
  // week or the group have their own motion or none, so the wave never repeats.
  useLayoutEffect(() => {
    if (!loaded || !daysRef.current) return;
    const runs = [...daysRef.current.querySelectorAll("[data-day]")].flatMap((day, column) =>
      [...day.querySelectorAll("[data-lesson]")].map((card, row) =>
        animate(
          card,
          [
            { opacity: 0, transform: "translateY(10px)" },
            { opacity: 1, transform: "none" },
          ],
          { duration: "enter", delay: staggerDelay(column + row) },
        ),
      ),
    );
    return () => runs.forEach((run) => run?.cancel());
  }, [loaded]);

  // On a phone the days are a swipeable strip: today comes first, other weeks start on Monday.
  useLayoutEffect(() => {
    const strip = scrollerRef.current;
    if (!strip || strip.scrollWidth <= strip.clientWidth) return;
    const todayItem = strip.querySelector<HTMLElement>('[aria-current="date"]');
    const inset = parseFloat(getComputedStyle(strip).paddingLeft) || 0;
    const left = todayItem ? todayItem.offsetLeft - inset : 0;
    strip.scrollTo?.({ left, behavior: "instant" });
  }, [monday, groupId, loaded]);

  if (failed) {
    return (
      <>
        <PageHeader title={t("schedule.title")} />
        <ErrorState
          onRetry={() => {
            // Back to the skeleton at once: the press is answered, not left hanging.
            setFailed(false);
            setReloadTick((n) => n + 1);
          }}
        />
      </>
    );
  }
  if (!terms || !lessons) {
    return (
      <>
        <PageHeader title={t("schedule.title")} />
        <WeekSkeleton />
      </>
    );
  }

  return (
    <>
      <PageHeader title={t("schedule.title")} lede={t("schedule.lede")} />
      <div className="grid gap-16">
        <MyBookings />
        <div className="flex flex-wrap items-end justify-between gap-12">
          {groups.length > 1 || isTeacher ? (
            <Select
              label={t("schedule.groupLabel")}
              className="w-full max-w-[16rem]"
              value={groupId}
              onChange={(event) => setGroupId(event.target.value)}
              placeholder={false}
              options={[
                ...(isTeacher ? [{ value: ALL, label: t("schedule.allMine") }] : []),
                ...groups.map(([value, label]) => ({ value, label })),
              ]}
            />
          ) : (
            <p className="text-body font-semibold text-ink">{groups[0]?.[1] ?? ""}</p>
          )}
          <div
            role="group"
            aria-label={t("schedule.weekNav")}
            className="flex flex-wrap items-center gap-8"
          >
            <Button
              variant="secondary"
              disabled={!canGoBack}
              onClick={() => goToWeek(addDaysIso(monday, -7))}
            >
              <span aria-hidden="true">←</span>
              <span className="sr-only">{t("schedule.prevWeek")}</span>
            </Button>
            <p aria-live="polite" className="min-w-[11rem] text-center">
              <span className="block text-body font-semibold text-ink tabular-nums">
                {week
                  ? t("schedule.weekTitle", {
                      number: week.number,
                      parity: t(`schedule.parity.${week.parity}`),
                    })
                  : t("schedule.outsideTerm")}
              </span>
              <span className="block text-small text-sub tabular-nums">
                {formatDayMonth(monday, locale)} – {formatDayMonth(sunday, locale)}
              </span>
            </p>
            <Button
              variant="secondary"
              disabled={!canGoForward}
              onClick={() => goToWeek(addDaysIso(monday, 7))}
            >
              <span aria-hidden="true">→</span>
              <span className="sr-only">{t("schedule.nextWeek")}</span>
            </Button>
            {!isCurrentWeek ? (
              <Button variant="quiet" onClick={() => goToWeek(weekStart(today))}>
                {t("schedule.thisWeek")}
              </Button>
            ) : null}
          </div>
        </div>

        {/* `min-w-0`: the grid cell must not grow to the width of the phone's day strip. */}
        <div ref={daysRef} className="min-w-0">
          {days.every((day) => day.lessons.length === 0) ? (
            <EmptyState title={t("schedule.emptyTitle")} text={t("schedule.emptyText")} />
          ) : (
            <ol
              ref={scrollerRef}
              aria-label={t("schedule.days")}
              className={cx(
                // Phone: a strip of days, one and a bit on screen, snapping to each day.
                "relative -mx-content-x-compact flex snap-x snap-mandatory gap-12 overflow-x-auto overscroll-x-contain px-content-x-compact pb-4 scroll-px-content-x-compact",
                // From `stack`: every day of the week side by side, five columns at 1280.
                "stack:mx-0 stack:grid stack:grid-cols-[repeat(auto-fit,minmax(10rem,1fr))] stack:overflow-visible stack:px-0 stack:pb-0",
              )}
            >
              {days.map((day) => {
                const isToday = day.date === today;
                const statuses = isToday ? todayStatuses(day.lessons, now) : null;
                const gaps = lessonGaps(day.lessons, isToday ? now : null);
                return (
                  <li
                    key={day.weekday}
                    data-day={day.weekday}
                    aria-current={isToday ? "date" : undefined}
                    className={cx(
                      // A long word wraps inside the column instead of stretching it: minmax(0,…) all the way down.
                      "grid w-[min(85%,22rem)] shrink-0 snap-start grid-cols-[minmax(0,1fr)] content-start gap-8 rounded-lg bg-surface p-12 inset-ring stack:w-auto",
                      isToday ? "inset-ring-signal" : "inset-ring-line",
                    )}
                  >
                    <h2 className="grid text-body font-semibold text-ink">
                      <span>{t(WEEKDAY_KEYS[day.weekday - 1] ?? "weekdayLong.1")}</span>
                      <span
                        className={cx(
                          "text-small tabular-nums",
                          isToday ? "font-semibold text-signal" : "font-normal text-sub",
                        )}
                      >
                        {formatDayMonth(day.date, locale)}
                        {isToday ? `, ${t("schedule.today")}` : ""}
                      </span>
                    </h2>
                    {day.lessons.length === 0 ? (
                      <p className="text-small text-sub">{t("schedule.noClasses")}</p>
                    ) : (
                      <ul className="grid grid-cols-[minmax(0,1fr)] gap-8">
                        {day.lessons.map((lesson, i) => {
                          const gap = i > 0 ? gaps[i - 1] : undefined;
                          return (
                            <Fragment key={lesson.id}>
                              {gap ? <GapRow gap={gap} until={lesson.starts_at} /> : null}
                              <LessonItem
                                lesson={lesson}
                                status={statuses?.get(lesson.id) ?? null}
                                now={now}
                                showGroup={groupId === ALL}
                                showTeacher={lesson.teacher.id !== me?.id}
                              />
                            </Fragment>
                          );
                        })}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </div>
    </>
  );
}

type Translate = ReturnType<typeof useLocale>["t"];

/** Longest break worth drawing at its real size, so a lunch break never pushes a short
 * day far below its neighbours; a gap always reads as at least a thin line. */
const GAP_MAX_PX = 64;
const GAP_MIN_PX = 10;
/** Below this, the break is too short to caption without crowding the column. */
const GAP_LABEL_MINUTES = 15;

/** A window between two pairs (DF3): height follows real minutes, "сейчас" only here if
 * `now` is actually in the break (a class itself already shows "Идёт" on its own card). */
function GapRow({ gap, until }: { gap: LessonGap; until: string }) {
  const { t } = useLocale();
  const height = Math.min(GAP_MAX_PX, Math.max(GAP_MIN_PX, gap.minutes));
  const showLabel = gap.current || gap.minutes >= GAP_LABEL_MINUTES;
  return (
    <li
      aria-hidden={!showLabel}
      style={{ minHeight: `${height}px` }}
      className={cx(
        "grid content-center justify-items-center rounded-sm",
        gap.current && "inset-ring-2 inset-ring-signal bg-signal-tint",
      )}
    >
      {showLabel ? (
        <p className={cx("text-micro font-semibold", gap.current ? "text-signal" : "text-sub")}>
          {gap.current
            ? t("schedule.breakUntil", { time: until })
            : t("schedule.breakMinutes", { minutes: gap.minutes })}
        </p>
      ) : null}
    </li>
  );
}

/** "Идёт, до 13:00" for the lesson on now, "Через 20 мин" for the next one today. */
export function statusLine(status: LessonStatus | null, t: Translate): string | null {
  if (status?.kind === "current") return t("schedule.nowUntil", { time: status.until });
  if (status?.kind !== "next") return null;
  const hours = Math.floor(status.inMinutes / 60);
  const minutes = status.inMinutes % 60;
  if (hours === 0) return t("schedule.startsIn", { minutes });
  if (minutes === 0) return t("schedule.startsInHoursOnly", { hours });
  return t("schedule.startsInHours", { hours, minutes });
}

function LessonItem({
  lesson,
  status,
  now,
  showGroup,
  showTeacher,
}: {
  lesson: LessonOut;
  /** Only today's lessons have one. */
  status: LessonStatus | null;
  /** Minutes since midnight, the same clock the statuses are counted by. */
  now: number;
  showGroup: boolean;
  /** A teacher's own classes don't repeat their name on every card. */
  showTeacher: boolean;
}) {
  const { t } = useLocale();
  const current = status?.kind === "current";
  const line = statusLine(status, t);
  const progress = current ? lessonProgress(lesson, now) : null;
  return (
    <li
      data-lesson={lesson.id}
      className={cx(
        "grid grid-cols-[minmax(0,1fr)] gap-4 rounded-md p-8",
        current ? "bg-signal-tint inset-ring-2 inset-ring-signal" : "bg-paper",
      )}
    >
      <div className="flex items-start justify-between gap-8">
        <p className="text-small font-semibold text-ink tabular-nums">
          {lesson.starts_at}–{lesson.ends_at}
        </p>
        {lesson.room ? (
          <Link
            to="/map"
            search={{ room: lesson.room.id }}
            className="group flex max-w-[calc(100%-3.5rem)] shrink-0 rounded-sm transition-transform duration-press ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100"
          >
            <RoomPlate
              number={lesson.room.name}
              current={current}
              caption={t("schedule.onMap")}
              className={cx(
                "max-w-full transition-colors duration-state ease-out",
                !current && "group-hover:bg-signal group-hover:[&>span]:text-on-signal",
              )}
            />
          </Link>
        ) : null}
      </div>
      {/* Its own row: next to the plate a 10rem column would break it into two lines. */}
      {line ? (
        <p
          className={cx(
            "text-small font-semibold text-pretty tabular-nums",
            current ? "text-signal" : "text-ink",
          )}
        >
          {current ? (
            <span
              aria-hidden="true"
              className="mr-6 inline-block h-8 w-8 animate-pulse rounded-full bg-signal motion-reduce:animate-none"
            />
          ) : null}
          {line}
        </p>
      ) : null}
      {progress ? (
        <div className="grid gap-4">
          {/* Decoration: the words under it say the same. */}
          <span aria-hidden="true" className="block h-4 overflow-hidden rounded-full bg-muted">
            <span
              data-testid="lesson-progress"
              className="block h-full origin-left rounded-full bg-signal transition-transform duration-count ease-out motion-reduce:transition-none"
              style={{ transform: `scaleX(${progress.share})` }}
            />
          </span>
          <p className="text-small text-sub tabular-nums">
            {t("schedule.minutesLeft", { minutes: progress.left })}
          </p>
        </div>
      ) : null}
      <p
        className={cx(
          "text-body font-semibold text-pretty break-words",
          status?.kind === "past" ? "text-sub" : "text-ink",
        )}
      >
        {lesson.subject.name}
      </p>
      <p className="flex items-center gap-4 text-small text-sub">
        <LessonTypeIcon kind={lesson.lesson_type} className="shrink-0" />
        <span>
          {t(`lessonType.${lesson.lesson_type}`)}
          {showGroup ? ` · ${lesson.group.code}` : ""}
          {lesson.week_parity !== "all" ? ` · ${t(`schedule.only.${lesson.week_parity}`)}` : ""}
        </span>
      </p>
      {showTeacher && lesson.teacher.full_name ? (
        <p className="text-small text-sub">{shortName(lesson.teacher.full_name)}</p>
      ) : null}
    </li>
  );
}
