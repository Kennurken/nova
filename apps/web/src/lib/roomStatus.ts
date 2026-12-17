/**
 * Room status from the timetable (DEMO-U4): busy while a class is on, "soon" in the last
 * 15 minutes of it, free otherwise — and what's next in the room today. The demo has no
 * live check-ins; this is the timetable's word for it, the same rule the map shows.
 */

import type { LessonOut, RoomSlotOut } from "@nova/api-client";
import { educationWeek, isoWeekday } from "./weeks";
import type { RoomStatus } from "../ui/StatusChip";

export const SOON_MINUTES = 15;

export function minutesOf(hhmm: string): number {
  return Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
}

/** Anything the timetable puts into a weekly slot: a lesson, or a room that is taken. */
export interface WeeklySlot {
  weekday: number;
  starts_at: string;
  ends_at: string;
  week_parity: "all" | "odd" | "even";
  room: { id: string } | null;
}

/** A room taken by somebody's class, with the caller's own lessons there (often none). */
export interface RoomClass extends WeeklySlot {
  room: { id: string };
  lesson_type: LessonOut["lesson_type"];
  lessons: LessonOut[];
}

/**
 * Who sits in which room: the whole university's occupancy, with the details of the
 * lessons the caller may see. Lessons alone would show a room as free while another
 * group has a class there.
 */
export function roomClasses(
  slots: readonly RoomSlotOut[],
  lessons: readonly LessonOut[],
): RoomClass[] {
  const keyOf = (roomId: string, s: Omit<WeeklySlot, "room">, type: string) =>
    [roomId, s.weekday, s.starts_at, s.ends_at, s.week_parity, type].join("|");
  const mine = new Map<string, LessonOut[]>();
  for (const lesson of lessons) {
    if (!lesson.room) continue;
    const key = keyOf(lesson.room.id, lesson, lesson.lesson_type);
    mine.set(key, [...(mine.get(key) ?? []), lesson]);
  }
  return slots.map(({ room_id, ...slot }) => ({
    ...slot,
    room: { id: room_id },
    lessons: mine.get(keyOf(room_id, slot, slot.lesson_type)) ?? [],
  }));
}

export interface RoomNow<T extends WeeklySlot = WeeklySlot> {
  status: RoomStatus;
  /** When the status changes: the end of the current class. */
  until: string | null;
  current: T | null;
  /** The next class in this room later today. */
  next: T | null;
}

interface TermDates {
  starts_on: string;
  ends_on: string;
}

/** The lessons that actually take place on `date`: its weekday, its week's parity, inside the term. */
export function lessonsOn<T extends WeeklySlot>(
  lessons: readonly T[],
  term: TermDates,
  date: string,
): T[] {
  const week = educationWeek(term.starts_on, term.ends_on, date);
  if (!week) return [];
  const weekday = isoWeekday(date);
  return lessons
    .filter((l) => l.weekday === weekday)
    .filter((l) => l.week_parity === "all" || l.week_parity === week.parity)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
}

export function roomNow<T extends WeeklySlot>(
  roomId: string,
  todays: readonly T[],
  now: number,
): RoomNow<T> {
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
