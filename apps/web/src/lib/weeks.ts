/**
 * Education weeks of a term — a faithful port of `services/api/app/structure/weeks.py`
 * (B2), so a class date the client proposes is one the server will actually accept.
 *
 * Week 1 is the Monday-to-Sunday week that contains the first day of the term,
 * whatever weekday that is. Pure functions over `YYYY-MM-DD` strings: no clock, no
 * time zone — the caller says which date it means.
 */

export type WeekParity = "odd" | "even";

export interface EducationWeek {
  number: number;
  parity: WeekParity;
}

function parseDate(iso: string): Date {
  const year = Number(iso.slice(0, 4));
  const month = Number(iso.slice(5, 7));
  const day = Number(iso.slice(8, 10));
  return new Date(Date.UTC(year, month - 1, day));
}

function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

/** ISO weekday: 1 (Monday) to 7 (Sunday), matching `Lesson.weekday`. */
export function isoWeekday(iso: string): number {
  const day = parseDate(iso).getUTCDay();
  return day === 0 ? 7 : day;
}

/** The Monday (as `YYYY-MM-DD`) of the week that contains `iso`. */
export function weekStart(iso: string): string {
  return formatDate(addDays(parseDate(iso), -(isoWeekday(iso) - 1)));
}

function daysBetween(a: string, b: string): number {
  return Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / 86_400_000);
}

/** The week of `iso` in a term running `startsOn`..`endsOn` (inclusive), or `null` outside it. */
export function educationWeek(startsOn: string, endsOn: string, iso: string): EducationWeek | null {
  if (iso < startsOn || iso > endsOn) return null;
  const number = Math.floor(daysBetween(weekStart(startsOn), iso) / 7) + 1;
  return { number, parity: number % 2 ? "odd" : "even" };
}

/** Every date in `startsOn`..`endsOn` that falls on `weekday` and matches `parity` ("all" always matches). */
export function occurrencesOf(
  startsOn: string,
  endsOn: string,
  weekday: number,
  parity: "all" | WeekParity,
): string[] {
  const offset = (weekday - isoWeekday(startsOn) + 7) % 7;
  const dates: string[] = [];
  for (let iso = formatDate(addDays(parseDate(startsOn), offset)); iso <= endsOn;) {
    const week = educationWeek(startsOn, endsOn, iso);
    if (week && (parity === "all" || week.parity === parity)) dates.push(iso);
    iso = formatDate(addDays(parseDate(iso), 7));
  }
  return dates;
}

/** `iso` moved by `days` (negative goes back), as `YYYY-MM-DD`. */
export function addDaysIso(iso: string, days: number): string {
  return formatDate(addDays(parseDate(iso), days));
}

/** `iso` as a short day.month in `locale`, for a table column header or similar. */
export function formatDayMonth(iso: string, locale: string): string {
  return parseDate(iso).toLocaleDateString(locale, {
    day: "2-digit",
    month: "2-digit",
    timeZone: "UTC",
  });
}

/** Today's date where the browser is, as `YYYY-MM-DD` (not UTC "today" near midnight). */
export function todayIso(): string {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}
