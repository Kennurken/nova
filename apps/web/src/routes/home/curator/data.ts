import type { GradeEventOut, GradeOut, GroupOut, LessonOut, TermOut } from "@nova/api-client";
import { lessonsOn, minutesOf } from "../../../lib/roomStatus";
import { addDaysIso } from "../../../lib/weeks";
import { currentTerm } from "../HomeHero";
import type { HomeApi } from "../useHomeLoad";

/** How far ahead "the next day with classes" looks. */
export const LOOKAHEAD_DAYS = 14;
/** Rows in the recent changes list. */
export const RECENT_LIMIT = 6;

export interface Curated {
  groups: GroupOut[];
  term: TermOut | undefined;
}

/** The groups this person curates and the term running today. */
export async function loadCurated(api: HomeApi, meId: string, iso: string): Promise<Curated> {
  const [groups, terms] = await Promise.all([
    api.structure.listGroups(),
    api.structure.listTerms({ on: iso }),
  ]);
  return { groups: groups.filter((g) => g.curator?.id === meId), term: currentTerm(terms) };
}

export interface DayPlan {
  /** `today`: classes still to come today. `none`: no classes today. `done`: all of today's are over. */
  kind: "today" | "none" | "done";
  /** The day the lessons are on, `YYYY-MM-DD`. */
  date: string;
  lessons: LessonOut[];
}

/**
 * What the hero shows: the classes of today that are not over yet, or, when there are none,
 * the first of the next days (up to two weeks) that has classes. `null`: nothing to show.
 */
export function planDay(
  lessons: readonly LessonOut[],
  term: TermOut,
  iso: string,
  nowMinutes: number,
  groupIds: ReadonlySet<string>,
): DayPlan | null {
  const mine = lessons.filter((l) => groupIds.has(l.group.id));
  const today = lessonsOn(mine, term, iso);
  const left = today.filter((l) => minutesOf(l.ends_at) > nowMinutes);
  if (left.length > 0) return { kind: "today", date: iso, lessons: left };
  for (let offset = 1; offset <= LOOKAHEAD_DAYS; offset += 1) {
    const date = addDaysIso(iso, offset);
    const next = lessonsOn(mine, term, date);
    if (next.length > 0) return { kind: today.length > 0 ? "done" : "none", date, lessons: next };
  }
  return null;
}

export function isNow(lesson: LessonOut, nowMinutes: number): boolean {
  return minutesOf(lesson.starts_at) <= nowMinutes && nowMinutes < minutesOf(lesson.ends_at);
}

/** Mean of the points, or `null` when there are none. */
export function averageOf(grades: readonly GradeOut[]): number | null {
  if (grades.length === 0) return null;
  return grades.reduce((sum, g) => sum + g.points, 0) / grades.length;
}

/**
 * The course of a group from its code ("SE-23-1": entered in 2023) and the term it is
 * looked at in: the academic year starts in autumn, so a January term belongs to the year before.
 */
export function courseOf(
  code: string,
  term: Pick<TermOut, "starts_on"> | undefined,
): number | null {
  const entered = /-(\d{2})-/.exec(code)?.[1];
  if (!entered || !term) return null;
  const year = Number(term.starts_on.slice(0, 4));
  const month = Number(term.starts_on.slice(5, 7));
  const academicStart = month >= 8 ? year : year - 1;
  const course = academicStart - (2000 + Number(entered)) + 1;
  return course >= 1 && course <= 7 ? course : null;
}

export interface ChangeRow {
  grade: GradeOut;
  studentName: string;
  subjectName: string;
  /** The last logged event, if the history has one. */
  last: GradeEventOut | null;
  /** More than one event: the grade was changed after it was first put in. */
  corrected: boolean;
}

/** The newest grades first. Ties keep the input order. */
export function newestGrades(grades: readonly GradeOut[], limit: number): GradeOut[] {
  return [...grades].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, limit);
}

export function lastEvent(events: readonly GradeEventOut[]): GradeEventOut | null {
  return events.reduce<GradeEventOut | null>(
    (best, e) => (!best || e.seq > best.seq ? e : best),
    null,
  );
}

/** "5 minutes ago", "yesterday", in the interface language. */
export function relativeTime(iso: string, nowMs: number, locale: string): string {
  const seconds = Math.round((Date.parse(iso) - nowMs) / 1000);
  const format = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const abs = Math.abs(seconds);
  if (abs < 60) return format.format(0, "second");
  if (abs < 3600) return format.format(Math.round(seconds / 60), "minute");
  if (abs < 86_400) return format.format(Math.round(seconds / 3600), "hour");
  if (abs < 86_400 * 30) return format.format(Math.round(seconds / 86_400), "day");
  return format.format(Math.round(seconds / (86_400 * 30)), "month");
}
