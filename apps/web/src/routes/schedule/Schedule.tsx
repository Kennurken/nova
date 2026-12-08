import type { LessonOut, TermOut } from "@nova/api-client";
import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { structureApi } from "../../lib/authStore";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { useAuth } from "../../lib/useAuth";
import { minutesOf as minutes } from "../../lib/roomStatus";
import { addDaysIso, educationWeek, formatDayMonth, todayIso, weekStart } from "../../lib/weeks";
import { Button } from "../../ui/Button";
import { PageHeader } from "../../ui/PageHeader";
import { RoomPlate } from "../../ui/RoomPlate";
import { Select } from "../../ui/Select";
import { EmptyState, ErrorState, LoadingState } from "../../ui/States";
import type { ScheduleSearch } from "./links";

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

  useEffect(() => {
    const id = setInterval(() => setNow(nowMinutes()), 60_000);
    return () => clearInterval(id);
  }, []);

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
  }, [today, reloadTick, seed.week]);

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

  if (failed) {
    return (
      <>
        <PageHeader title={t("schedule.title")} />
        <ErrorState onRetry={() => setReloadTick((n) => n + 1)} />
      </>
    );
  }
  if (!terms || !lessons) {
    return (
      <>
        <PageHeader title={t("schedule.title")} />
        <LoadingState />
      </>
    );
  }

  return (
    <>
      <PageHeader title={t("schedule.title")} lede={t("schedule.lede")} />
      <div className="grid gap-16">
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
              onClick={() => setMonday(addDaysIso(monday, -7))}
            >
              <span aria-hidden="true">←</span>
              <span className="sr-only">{t("schedule.prevWeek")}</span>
            </Button>
            <p aria-live="polite" className="min-w-[13rem] text-center">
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
              onClick={() => setMonday(addDaysIso(monday, 7))}
            >
              <span aria-hidden="true">→</span>
              <span className="sr-only">{t("schedule.nextWeek")}</span>
            </Button>
            {!isCurrentWeek ? (
              <Button variant="quiet" onClick={() => setMonday(weekStart(today))}>
                {t("schedule.thisWeek")}
              </Button>
            ) : null}
          </div>
        </div>

        {days.every((day) => day.lessons.length === 0) ? (
          <EmptyState title={t("schedule.emptyTitle")} text={t("schedule.emptyText")} />
        ) : (
          <ol className="grid gap-12 stack:grid-cols-[repeat(auto-fit,minmax(11rem,1fr))]">
            {days.map((day) => {
              const isToday = day.date === today;
              return (
                <li
                  key={day.weekday}
                  aria-current={isToday ? "date" : undefined}
                  className={cx(
                    "grid content-start gap-8 rounded-lg bg-surface p-12 inset-ring inset-ring-line",
                    isToday && "inset-ring-2 inset-ring-signal",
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
                      {isToday ? ` · ${t("schedule.today")}` : ""}
                    </span>
                  </h2>
                  {day.lessons.length === 0 ? (
                    <p className="text-small text-sub">{t("schedule.noClasses")}</p>
                  ) : (
                    <ul className="grid gap-8">
                      {day.lessons.map((lesson) => {
                        const current =
                          isToday &&
                          now >= minutes(lesson.starts_at) &&
                          now < minutes(lesson.ends_at);
                        return (
                          <LessonItem
                            key={lesson.id}
                            lesson={lesson}
                            current={current}
                            showGroup={groupId === ALL}
                          />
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
    </>
  );
}

function LessonItem({
  lesson,
  current,
  showGroup,
}: {
  lesson: LessonOut;
  current: boolean;
  showGroup: boolean;
}) {
  const { t } = useLocale();
  return (
    <li className={cx("grid gap-4 rounded-md p-8", current ? "bg-signal-tint" : "bg-paper")}>
      <div className="flex items-start justify-between gap-8">
        <p className="grid text-small font-semibold text-ink tabular-nums">
          <span>
            {lesson.starts_at}–{lesson.ends_at}
          </span>
          {current ? <span className="text-signal">{t("schedule.now")}</span> : null}
        </p>
        {lesson.room ? (
          <Link
            to="/map"
            search={{ room: lesson.room.id }}
            className="shrink-0 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal"
            aria-label={t("schedule.whereIs", { room: lesson.room.name })}
          >
            <RoomPlate number={lesson.room.name} current={current} />
          </Link>
        ) : null}
      </div>
      <p className="text-body font-semibold text-pretty break-words text-ink">
        {lesson.subject.name}
      </p>
      <p className="text-small text-sub">
        {t(`lessonType.${lesson.lesson_type}`)}
        {showGroup ? ` · ${lesson.group.code}` : ""}
        {lesson.week_parity !== "all" ? ` · ${t(`schedule.only.${lesson.week_parity}`)}` : ""}
      </p>
      {lesson.teacher.full_name ? (
        <p className="text-small text-sub">{shortName(lesson.teacher.full_name)}</p>
      ) : null}
    </li>
  );
}
