import type { GradeOut, LessonOut, MemberOut, TermOut } from "@nova/api-client";
import { lessonsOn, minutesOf } from "../../../lib/roomStatus";
import { addDaysIso, occurrencesOf, weekStart } from "../../../lib/weeks";

/** How far ahead "next lesson" looks when nothing is left today. */
export const LOOKAHEAD_DAYS = 7;

export interface NextLesson {
  lesson: LessonOut;
  /** `YYYY-MM-DD` of the day it takes place. */
  date: string;
  /** Days from today: 0 is today. */
  daysAhead: number;
  /** True when it is on right now. */
  current: boolean;
  /** Minutes until it starts, or until it ends when `current`. Zero for another day. */
  minutes: number;
}

/**
 * The lesson that is on now or starts next: today first, then the next days that have
 * one. `lessons` are this teacher's lessons of the term.
 */
export function findNextLesson(
  lessons: readonly LessonOut[],
  term: TermOut,
  today: string,
  nowMinutes: number,
): NextLesson | null {
  for (let daysAhead = 0; daysAhead <= LOOKAHEAD_DAYS; daysAhead++) {
    const date = addDaysIso(today, daysAhead);
    for (const lesson of lessonsOn(lessons, term, date)) {
      if (daysAhead > 0) return { lesson, date, daysAhead, current: false, minutes: 0 };
      const start = minutesOf(lesson.starts_at);
      const end = minutesOf(lesson.ends_at);
      if (nowMinutes >= end) continue;
      const current = nowMinutes >= start;
      return { lesson, date, daysAhead, current, minutes: (current ? end : start) - nowMinutes };
    }
  }
  return null;
}

/** Number of lessons that take place from Monday to Sunday of the week of `today`. */
export function lessonsThisWeek(
  lessons: readonly LessonOut[],
  term: TermOut,
  today: string,
): number {
  const monday = weekStart(today);
  let count = 0;
  for (let day = 0; day < 7; day++)
    count += lessonsOn(lessons, term, addDaysIso(monday, day)).length;
  return count;
}

export interface Pair {
  groupId: string;
  groupCode: string;
  subjectId: string;
  subjectName: string;
}

/** Group and subject pairs the lessons cover, sorted by group then subject. */
export function pairsOf(lessons: readonly LessonOut[]): Pair[] {
  const byKey = new Map<string, Pair>();
  for (const l of lessons) {
    byKey.set(`${l.group.id}|${l.subject.id}`, {
      groupId: l.group.id,
      groupCode: l.group.code,
      subjectId: l.subject.id,
      subjectName: l.subject.name,
    });
  }
  return [...byKey.values()].sort(
    (a, b) => a.groupCode.localeCompare(b.groupCode) || a.subjectName.localeCompare(b.subjectName),
  );
}

export interface Gap extends Pair {
  /** Student-by-lesson cells of past lessons without a grade. */
  empty: number;
  /** The earliest date with an empty cell. */
  since: string;
}

/**
 * Empty cells of one journal: for every past class of the pair (up to yesterday) and every
 * member, the cell is empty when no class grade exists for that student, lesson and date.
 */
export function gapOf(
  pair: Pair,
  lessons: readonly LessonOut[],
  term: TermOut,
  members: readonly MemberOut[],
  grades: readonly GradeOut[],
  today: string,
): Gap | null {
  const graded = new Set(
    grades
      .filter((g) => g.kind === "class" && g.lesson_id && g.held_on)
      .map((g) => `${g.student_id}|${g.lesson_id}|${g.held_on}`),
  );
  let empty = 0;
  let since = "";
  for (const lesson of lessons) {
    if (lesson.group.id !== pair.groupId || lesson.subject.id !== pair.subjectId) continue;
    for (const heldOn of occurrencesOf(
      term.starts_on,
      term.ends_on,
      lesson.weekday,
      lesson.week_parity,
    )) {
      if (heldOn >= today) continue;
      let missing = 0;
      for (const m of members) if (!graded.has(`${m.id}|${lesson.id}|${heldOn}`)) missing++;
      if (missing === 0) continue;
      empty += missing;
      if (!since || heldOn < since) since = heldOn;
    }
  }
  return empty > 0 ? { ...pair, empty, since } : null;
}
