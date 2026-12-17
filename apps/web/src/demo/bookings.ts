/**
 * Room bookings of the demo (DF2, DF10): the same rules as `services/api/app/api/bookings.py`
 * and `app/bookings/rules.py`, over the fixture's pair grid and lessons, kept in memory.
 *
 * One booking takes one room for one pair on one date. The university's time is UTC+5,
 * a room can be booked up to 30 days ahead, one person holds at most 10 upcoming bookings,
 * and a pair that has ended can be neither booked nor cancelled.
 */
import type { BookingCell, BookingOut, DayOut, FreeRoomOut, PairSlotOut } from "@nova/api-client";
import type { UniversityRole } from "@nova/types";
import { isStudent } from "../lib/roles";
import { addDaysIso, educationWeek, isoWeekday } from "../lib/weeks";
import type { Lesson, Room, Term } from "./university";

export const HORIZON_DAYS = 30;
export const ACTIVE_LIMIT = 10;
export const PURPOSE_MAX = 120;
/** Kazakhstan has one time zone, UTC+5, since 1 March 2024. */
const OFFSET_MINUTES = 5 * 60;

const BOOKERS: ReadonlySet<UniversityRole> = new Set(["teacher", "curator", "university_admin"]);

export function canBook(role: UniversityRole): boolean {
  return BOOKERS.has(role);
}

export class BookingError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface Booker {
  id: string;
  role: UniversityRole;
  fullName: string;
}

interface Stored {
  id: string;
  roomId: string;
  date: string;
  slot: number;
  purpose: string;
  bookedBy: string;
  by: string;
  cancelledAt: Date | null;
}

export interface BookingWorld {
  slots: readonly PairSlotOut[];
  rooms: readonly (Room & { capacity?: number | null })[];
  lessons: readonly Lesson[];
  terms: readonly Term[];
}

function minutesOf(hhmm: string): number {
  return Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
}

/** The university's local date and minute of the day at `now`. */
export function localNow(now: Date): { date: string; minute: number } {
  const shifted = new Date(now.getTime() + OFFSET_MINUTES * 60_000);
  return {
    date: shifted.toISOString().slice(0, 10),
    minute: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
  };
}

/** "Ахметов Арман" → "Ахметов А.", as `_short_name` on the server. */
export function shortName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  const [last, first] = parts;
  return first ? `${last} ${[...first][0]}.` : (last ?? "");
}

function lessonMeets(lesson: Lesson, terms: readonly Term[], date: string): boolean {
  if (lesson.weekday !== isoWeekday(date)) return false;
  const term = terms.find((t) => t.id === lesson.term.id);
  if (!term) return false;
  const week = educationWeek(term.starts_on, term.ends_on, date);
  if (!week) return false;
  return lesson.week_parity === "all" || lesson.week_parity === week.parity;
}

/** Half-open: a pair ending at 09:50 does not touch one starting at 09:50. */
function overlaps(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return minutesOf(aStart) < minutesOf(bEnd) && minutesOf(bStart) < minutesOf(aEnd);
}

export function createBookings(
  world: BookingWorld,
  newId: () => string = () => crypto.randomUUID(),
) {
  const store: Stored[] = [];

  const slotOf = (number: number): PairSlotOut => {
    const found = world.slots.find((s) => s.number === number);
    if (!found) throw new BookingError(422, "slot_unknown", "There is no such pair in the grid");
    return found;
  };

  const lessonHolds = (roomId: string, date: string, slot: PairSlotOut): boolean =>
    world.lessons.some(
      (l) =>
        l.room?.id === roomId &&
        lessonMeets(l, world.terms, date) &&
        overlaps(l.starts_at, l.ends_at, slot.starts_at, slot.ends_at),
    );

  const active = (roomId: string, date: string, slot: number): Stored | undefined =>
    store.find(
      (b) => b.cancelledAt === null && b.roomId === roomId && b.date === date && b.slot === slot,
    );

  /** The pair has not ended yet at `now`. */
  const upcoming = (b: Stored, now: Date): boolean => {
    const local = localNow(now);
    if (b.date !== local.date) return b.date > local.date;
    const slot = world.slots.find((s) => s.number === b.slot);
    return slot ? minutesOf(slot.ends_at) > local.minute : false;
  };

  const out = (b: Stored, me: Booker): BookingOut => {
    const slot = slotOf(b.slot);
    return {
      id: b.id,
      room_id: b.roomId,
      date: b.date,
      slot: b.slot,
      starts_at: slot.starts_at,
      ends_at: slot.ends_at,
      purpose: b.purpose,
      by: b.by,
      mine: b.bookedBy === me.id,
    };
  };

  const roomsOf = (buildingId?: string) =>
    world.rooms
      .filter((r) => !buildingId || r.building_id === buildingId)
      .sort(
        (a, b) =>
          a.building_name.localeCompare(b.building_name) || a.name.localeCompare(b.name, "ru"),
      );

  return {
    slots: (): PairSlotOut[] => [...world.slots],

    day(me: Booker, date: string, buildingId?: string): DayOut {
      const staff = !isStudent(me.role);
      return {
        date,
        slots: [...world.slots],
        rooms: roomsOf(buildingId).map((room) => ({
          room_id: room.id,
          building_id: room.building_id,
          name: room.name,
          capacity: room.capacity ?? null,
          cells: world.slots.map((slot): BookingCell => {
            const booking = active(room.id, date, slot.number);
            if (booking) {
              return {
                slot: slot.number,
                state: "booking",
                booking: {
                  id: booking.id,
                  mine: booking.bookedBy === me.id,
                  by: staff ? booking.by : null,
                  purpose: staff ? booking.purpose : null,
                },
              };
            }
            return {
              slot: slot.number,
              state: lessonHolds(room.id, date, slot) ? "lesson" : "free",
              booking: null,
            };
          }),
        })),
      };
    },

    /** Free rooms that fit `seats`, the tightest first; a room of unknown size never. */
    free(date: string, slotNumber: number, seats: number, buildingId?: string): FreeRoomOut[] {
      const slot = slotOf(slotNumber);
      return roomsOf(buildingId)
        .filter(
          (r) =>
            r.capacity != null &&
            r.capacity >= seats &&
            !active(r.id, date, slotNumber) &&
            !lessonHolds(r.id, date, slot),
        )
        .sort(
          (a, b) =>
            (a.capacity ?? 0) - (b.capacity ?? 0) ||
            a.building_name.localeCompare(b.building_name) ||
            a.name.localeCompare(b.name, "ru"),
        )
        .map((r) => ({
          room_id: r.id,
          building_id: r.building_id,
          name: r.name,
          capacity: r.capacity ?? 0,
        }));
    },

    mine(me: Booker, now: Date): BookingOut[] {
      return store
        .filter((b) => b.bookedBy === me.id && b.cancelledAt === null && upcoming(b, now))
        .sort((a, b) => a.date.localeCompare(b.date) || a.slot - b.slot)
        .map((b) => out(b, me));
    },

    book(
      me: Booker,
      body: { room_id: string; date: string; slot: number; purpose?: string },
      now: Date,
    ): BookingOut {
      if (!canBook(me.role)) throw new BookingError(403, "forbidden", "Forbidden");
      const slot = slotOf(body.slot);
      const local = localNow(now);
      if (
        body.date < local.date ||
        (body.date === local.date && minutesOf(slot.ends_at) <= local.minute)
      ) {
        throw new BookingError(422, "date_past", "This slot has already passed");
      }
      if (body.date > addDaysIso(local.date, HORIZON_DAYS)) {
        throw new BookingError(
          422,
          "date_too_far",
          `A room can be booked at most ${HORIZON_DAYS} days ahead`,
        );
      }
      if (!world.rooms.some((r) => r.id === body.room_id)) {
        throw new BookingError(404, "not_found", "Not found");
      }
      if (lessonHolds(body.room_id, body.date, slot)) {
        throw new BookingError(409, "slot_taken", "A lesson is held in this room at that time");
      }
      const held = store.filter(
        (b) => b.bookedBy === me.id && b.cancelledAt === null && upcoming(b, now),
      ).length;
      if (held >= ACTIVE_LIMIT) {
        throw new BookingError(
          409,
          "too_many_bookings",
          `At most ${ACTIVE_LIMIT} upcoming bookings per person`,
        );
      }
      if (active(body.room_id, body.date, body.slot)) {
        throw new BookingError(409, "slot_taken", "This room is already booked at that time");
      }
      const purpose = (body.purpose ?? "").trim().slice(0, PURPOSE_MAX);
      const booking: Stored = {
        id: newId(),
        roomId: body.room_id,
        date: body.date,
        slot: body.slot,
        purpose,
        bookedBy: me.id,
        by: shortName(me.fullName),
        cancelledAt: null,
      };
      store.push(booking);
      return out(booking, me);
    },

    cancel(me: Booker, id: string, now: Date): void {
      if (!canBook(me.role)) throw new BookingError(403, "forbidden", "Forbidden");
      const booking = store.find(
        (b) =>
          b.id === id &&
          b.cancelledAt === null &&
          (b.bookedBy === me.id || me.role === "university_admin"),
      );
      if (!booking) throw new BookingError(404, "not_found", "Not found");
      if (!upcoming(booking, now)) {
        throw new BookingError(409, "booking_past", "This pair is over, the booking stays");
      }
      booking.cancelledAt = now;
    },
  };
}

export type DemoBookings = ReturnType<typeof createBookings>;
