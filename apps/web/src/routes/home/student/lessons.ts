import type { LessonOut, TermOut } from "@nova/api-client";
import { lessonsOn, minutesOf } from "../../../lib/roomStatus";
import { addDaysIso } from "../../../lib/weeks";

/** How far ahead "the next lesson" looks: two weeks cover a holiday gap. */
const LOOKAHEAD_DAYS = 14;

/** A grade under this many points (of 100) is shown as a low score, with a word and an icon. */
export const LOW_SCORE = 50;

export interface NextLesson {
  lesson: LessonOut;
  /** `YYYY-MM-DD` of the day it takes place. */
  date: string;
  /** Days from today: 0 is today. */
  offset: number;
  /** True when it is on right now. */
  current: boolean;
}

/**
 * The lesson the student needs next: the one on now, else the next one today, else the first
 * one of the next day that has lessons. `null` when the term has nothing more in the next weeks.
 */
export function nextLesson(
  lessons: readonly LessonOut[],
  term: Pick<TermOut, "starts_on" | "ends_on">,
  today: string,
  nowMinutes: number,
): NextLesson | null {
  for (let offset = 0; offset <= LOOKAHEAD_DAYS; offset++) {
    const date = addDaysIso(today, offset);
    const day = lessonsOn(lessons, term, date);
    const lesson = offset === 0 ? day.find((l) => minutesOf(l.ends_at) > nowMinutes) : day[0];
    if (lesson) {
      const current = offset === 0 && minutesOf(lesson.starts_at) <= nowMinutes;
      return { lesson, date, offset, current };
    }
  }
  return null;
}

/** Minutes until the lesson starts (negative once it has begun). Same-day only. */
export const minutesUntil = (lesson: LessonOut, nowMinutes: number) =>
  minutesOf(lesson.starts_at) - nowMinutes;

export const minutesLeft = (lesson: LessonOut, nowMinutes: number) =>
  minutesOf(lesson.ends_at) - nowMinutes;
