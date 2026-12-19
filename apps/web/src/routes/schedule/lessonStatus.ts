import type { LessonOut } from "@nova/api-client";
import { minutesOf } from "../../lib/roomStatus";

/** Where a lesson of today stands against the clock. Other days have no status. */
export type LessonStatus =
  | { kind: "current"; until: string }
  | { kind: "next"; inMinutes: number }
  | { kind: "past" }
  | { kind: "later" };

/**
 * Status of each of today's lessons at `nowMinutes` (minutes since midnight), by id.
 * The one on now is `current`; the first one that has not started is `next`, even
 * while another is on, so the break before it is visible too.
 */
export function todayStatuses(
  lessons: readonly LessonOut[],
  nowMinutes: number,
): Map<string, LessonStatus> {
  const result = new Map<string, LessonStatus>();
  let nextFound = false;
  const sorted = [...lessons].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  for (const lesson of sorted) {
    const starts = minutesOf(lesson.starts_at);
    const ends = minutesOf(lesson.ends_at);
    if (nowMinutes >= ends) result.set(lesson.id, { kind: "past" });
    else if (nowMinutes >= starts)
      result.set(lesson.id, { kind: "current", until: lesson.ends_at });
    else if (!nextFound) {
      nextFound = true;
      result.set(lesson.id, { kind: "next", inMinutes: starts - nowMinutes });
    } else result.set(lesson.id, { kind: "later" });
  }
  return result;
}

/** How much of a lesson has passed at `nowMinutes`: the share from 0 to 1 and the minutes left. */
export function lessonProgress(
  lesson: Pick<LessonOut, "starts_at" | "ends_at">,
  nowMinutes: number,
): { share: number; left: number } {
  const starts = minutesOf(lesson.starts_at);
  const ends = minutesOf(lesson.ends_at);
  if (ends <= starts) return { share: 1, left: 0 };
  const at = Math.min(ends, Math.max(starts, nowMinutes));
  return { share: (at - starts) / (ends - starts), left: ends - at };
}

/** Milliseconds from `now` to the start of the next minute, so the clock ticks on the minute. */
export function msToNextMinute(now: Date): number {
  return 60_000 - (now.getSeconds() * 1000 + now.getMilliseconds());
}

export interface LessonGap {
  minutes: number;
  /** `now` falls inside this break (only possible on today's column). */
  current: boolean;
}

/**
 * The break after each lesson but the last, in minutes (DF3: a window between pairs is
 * part of the day too, not just empty space). `null` where one lesson starts the moment
 * the one before it ends — nothing to draw. Two lessons that overlap (bad data) also
 * get `null`: a negative gap has nothing to show.
 */
export function lessonGaps(
  lessons: readonly LessonOut[],
  nowMinutes: number | null,
): (LessonGap | null)[] {
  const sorted = [...lessons].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const result: (LessonGap | null)[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const next = sorted[i];
    if (!prev || !next) continue; // unreachable: i stays inside sorted's bounds
    const from = minutesOf(prev.ends_at);
    const to = minutesOf(next.starts_at);
    const minutes = to - from;
    if (minutes <= 0) {
      result.push(null);
      continue;
    }
    result.push({ minutes, current: nowMinutes !== null && nowMinutes >= from && nowMinutes < to });
  }
  return result;
}
