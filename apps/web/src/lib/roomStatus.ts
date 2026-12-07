/**
 * Room status from the timetable (DEMO-U4): busy while a class is on, "soon" in the last
 * 15 minutes of it, free otherwise — and what's next in the room today. The demo has no
 * live check-ins; this is the timetable's word for it, the same rule the map shows.
 */

import type { LessonOut } from "@nova/api-client";
import { educationWeek, isoWeekday } from "./weeks";
import type { RoomStatus } from "../ui/StatusChip";

export const SOON_MINUTES = 15;

export function minutesOf(hhmm: string): number {
  return Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
}

export interface RoomNow {
  status: RoomStatus;
  /** When the status changes: the end of the current class. */
  until: string | null;
  current: LessonOut | null;
  /** The next class in this room later today. */
  next: LessonOut | null;
}

interface TermDates {
  starts_on: string;
  ends_on: string;
}

/** The lessons that actually take place on `date`: its weekday, its week's parity, inside the term. */
export function lessonsOn(
  lessons: readonly LessonOut[],
  term: TermDates,
  date: string,
): LessonOut[] {
  const week = educationWeek(term.starts_on, term.ends_on, date);
  if (!week) return [];
  const weekday = isoWeekday(date);
  return lessons
    .filter((l) => l.weekday === weekday)
    .filter((l) => l.week_parity === "all" || l.week_parity === week.parity)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
}

export function roomNow(roomId: string, todays: readonly LessonOut[], now: number): RoomNow {
  const here = todays.filter((l) => l.room?.id === roomId);
  const current =
    here.find((l) => minutesOf(l.starts_at) <= now && now < minutesOf(l.ends_at)) ?? null;
  const next = here.find((l) => minutesOf(l.starts_at) > now) ?? null;
  if (!current) return { status: "free", until: next?.starts_at ?? null, current, next };
  const left = minutesOf(current.ends_at) - now;
  return { status: left <= SOON_MINUTES ? "soon" : "busy", until: current.ends_at, current, next };
}

/** Floor of a room from its number as written on the door: "204" → 2, "L1" → 1. */
export function floorOf(name: string): number {
  const digits = /^\d+/.exec(name)?.[0];
  if (!digits) return 1;
  return digits.length >= 3 ? Number(digits.slice(0, digits.length - 2)) : 1;
}
