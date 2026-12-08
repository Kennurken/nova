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

/** Milliseconds from `now` to the start of the next minute, so the clock ticks on the minute. */
export function msToNextMinute(now: Date): number {
  return 60_000 - (now.getSeconds() * 1000 + now.getMilliseconds());
}
