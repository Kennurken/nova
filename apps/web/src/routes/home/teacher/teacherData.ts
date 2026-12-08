import type { GradeOut, LessonOut, TermOut } from "@nova/api-client";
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
  /** Past class days of the pair on which nobody in the group has a grade. */
  unfilled: number;
  /** The earliest such day. */
  since: string;
}

/**
 * Unfilled days of one journal: a class day of the pair up to yesterday is unfilled when the
 * group has no class grade for the subject on that date at all. A student who was absent or
 * not asked does not make a gap; a day nobody was graded does. Lectures are not graded.
 */
export function gapOf(
  pair: Pair,
  lessons: readonly LessonOut[],
  term: TermOut,
  grades: readonly GradeOut[],
  today: string,
): Gap | null {
  const gradedDays = new Set(
    grades.filter((g) => g.kind === "class" && g.held_on).map((g) => g.held_on),
  );
  const unfilledDays = new Set<string>();
  for (const lesson of lessons) {
    if (lesson.group.id !== pair.groupId || lesson.subject.id !== pair.subjectId) continue;
    // Lectures carry no class grades (only practice and lab do), so they are never a gap.
    if (lesson.lesson_type === "lecture") continue;
    for (const heldOn of occurrencesOf(
      term.starts_on,
      term.ends_on,
      lesson.weekday,
      lesson.week_parity,
    )) {
      if (heldOn < today && !gradedDays.has(heldOn)) unfilledDays.add(heldOn);
    }
  }
  if (unfilledDays.size === 0) return null;
  return { ...pair, unfilled: unfilledDays.size, since: [...unfilledDays].sort()[0] ?? "" };
}
