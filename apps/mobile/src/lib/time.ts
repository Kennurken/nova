/**
 * The university's clock and education weeks, the same rules as the site
 * (`apps/web/src/lib/campusTime.ts`, `weeks.ts`) and the API (`app/structure/weeks.py`).
 * Dates are `YYYY-MM-DD` strings, so the phone's own time zone never matters.
 */
import type { LessonOut, TermOut } from "@nova/api-client";

export type TermDates = Pick<TermOut, "starts_on" | "ends_on">;

/** Kazakhstan is UTC+5 everywhere since 1 March 2024. */
const OFFSET_MINUTES = 5 * 60;
const DAY_MS = 86_400_000;

export interface CampusNow {
  date: string;
  minute: number;
}

export function campusNow(now: Date = new Date()): CampusNow {
  const shifted = new Date(now.getTime() + OFFSET_MINUTES * 60_000);
  return {
    date: shifted.toISOString().slice(0, 10),
    minute: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
  };
}

const utc = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

export const addDays = (iso: string, days: number) =>
  new Date(utc(iso) + days * DAY_MS).toISOString().slice(0, 10);

/** ISO weekday: 1 (Monday) to 7 (Sunday). */
export const isoWeekday = (iso: string) => new Date(utc(iso)).getUTCDay() || 7;

export const weekStart = (iso: string) => addDays(iso, 1 - isoWeekday(iso));

/** Week 1 is the Monday-to-Sunday week with the first day of the term. */
export function educationWeek(term: TermDates, iso: string) {
  if (iso < term.starts_on || iso > term.ends_on) return null;
  const number = Math.floor((utc(iso) - utc(weekStart(term.starts_on))) / (7 * DAY_MS)) + 1;
  return { number, parity: number % 2 ? ("odd" as const) : ("even" as const) };
}

export const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** `dd.mm`, the same in all three languages. */
export const dayMonth = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;

/** The lessons that take place on `date`, in order. */
export function lessonsOn(lessons: readonly LessonOut[], term: TermDates, date: string) {
  const week = educationWeek(term, date);
  if (!week) return [];
  const weekday = isoWeekday(date);
  return lessons
    .filter((l) => l.weekday === weekday)
    .filter((l) => l.week_parity === "all" || l.week_parity === week.parity)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
}

const LOOKAHEAD_DAYS = 14;

export interface NextLesson {
  lesson: LessonOut;
  date: string;
  /** Days from today: 0 is today. */
  offset: number;
  current: boolean;
}

/** The lesson on now, else the next one within two weeks. */
export function nextLesson(
  lessons: readonly LessonOut[],
  term: TermDates,
  now: CampusNow,
): NextLesson | null {
  for (let offset = 0; offset <= LOOKAHEAD_DAYS; offset++) {
    const date = addDays(now.date, offset);
    const day = lessonsOn(lessons, term, date);
    const lesson = offset === 0 ? day.find((l) => minutesOf(l.ends_at) > now.minute) : day[0];
    if (lesson) {
      const current = offset === 0 && minutesOf(lesson.starts_at) <= now.minute;
      return { lesson, date, offset, current };
    }
  }
  return null;
}

/** How much of the lesson has passed, 0 to 1. */
export function progressOf(lesson: Pick<LessonOut, "starts_at" | "ends_at">, minute: number) {
  const from = minutesOf(lesson.starts_at);
  const to = minutesOf(lesson.ends_at);
  return to <= from ? 1 : Math.min(1, Math.max(0, (minute - from) / (to - from)));
}

/** Floor from the number on the door: "204" is 2, "L1" is 1. */
export function floorOf(room: string): number {
  const digits = /^\d+/.exec(room)?.[0] ?? "";
  return digits.length >= 3 ? Number(digits.slice(0, -2)) : 1;
}
