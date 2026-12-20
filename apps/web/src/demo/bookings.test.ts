import { describe, expect, it } from "vitest";
import { ACTIVE_LIMIT, BookingError, createBookings, localNow, shortName } from "./bookings";
import type { Lesson } from "./university";

const SLOTS = [
  { number: 1, starts_at: "08:30", ends_at: "09:50" },
  { number: 2, starts_at: "10:00", ends_at: "11:20" },
  { number: 3, starts_at: "11:40", ends_at: "13:00" },
];
const TERM = {
  id: "t1",
  code: "F26",
  name: "Осень",
  starts_on: "2026-09-01",
  ends_on: "2026-12-31",
};
const ROOM = { id: "r1", name: "101", building_id: "b1", building_name: "Главный", capacity: 30 };
const BIG = { id: "r2", name: "201", building_id: "b1", building_name: "Главный", capacity: 120 };
const UNMEASURED = { id: "r3", name: "301", building_id: "b1", building_name: "Главный" };

// Thursday 2026-12-17 sits in week 16 of a term starting on Tuesday 2026-09-01: even.
const lesson = (over: Partial<Lesson>): Lesson => ({
  id: "l1",
  term: { id: "t1", code: "F26" },
  lesson_type: "lecture",
  group: { id: "g1", code: "SE-23-1" },
  subject: { id: "s1", code: "ALG", name: "Алгоритмы" },
  teacher: { id: "p1", full_name: "Иванов Иван" },
  room: ROOM,
  weekday: 4,
  starts_at: "10:00",
  ends_at: "11:20",
  week_parity: "all",
  ...over,
});

const teacher = { id: "u1", role: "teacher" as const, fullName: "Сейткали Айгерим Нурлановна" };
const curator = { id: "u2", role: "curator" as const, fullName: "Ким Ольга" };
const admin = { id: "u3", role: "university_admin" as const, fullName: "Админ" };
const student = { id: "u4", role: "student" as const, fullName: "Студент Тест" };

/** 2026-12-17 at `hhmm` in Kazakhstan (UTC+5). */
const at = (hhmm: string, date = "2026-12-17") => new Date(`${date}T${hhmm}:00+05:00`);

function world(lessons: Lesson[] = []) {
  let n = 0;
  return createBookings(
    { slots: SLOTS, rooms: [ROOM, BIG, UNMEASURED], lessons, terms: [TERM] },
    () => `b${++n}`,
  );
}

function codeOf(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    if (error instanceof BookingError) return `${error.status} ${error.code}`;
    throw error;
  }
  return "ok";
}

describe("demo bookings", () => {
  it("counts the university's time as UTC+5", () => {
    expect(localNow(new Date("2026-12-17T20:30:00Z"))).toEqual({ date: "2026-12-18", minute: 90 });
  });

  it("shortens a name like the server", () => {
    expect(shortName("Сейткали Айгерим Нурлановна")).toBe("Сейткали А.");
    expect(shortName("Админ")).toBe("Админ");
  });

  it("marks lessons, bookings and free pairs, and hides who booked from students", () => {
    const b = world([lesson({})]);
    b.book(
      teacher,
      { room_id: "r1", date: "2026-12-17", slot: 3, purpose: "Консультация" },
      at("08:00"),
    );
    const cells = (me: typeof teacher | typeof student) =>
      b.day(me, "2026-12-17").rooms.find((r) => r.room_id === "r1")?.cells;
    expect(cells(teacher)?.map((c) => c.state)).toEqual(["free", "lesson", "booking"]);
    expect(cells(teacher)?.[2]?.booking).toEqual({
      id: "b1",
      mine: true,
      by: "Сейткали А.",
      purpose: "Консультация",
    });
    expect(cells(student)?.[2]?.booking).toEqual({
      id: "b1",
      mine: false,
      by: null,
      purpose: null,
    });
  });

  it("follows the week parity of a lesson", () => {
    const odd = world([lesson({ week_parity: "odd" })]);
    expect(odd.day(teacher, "2026-12-17").rooms[0]?.cells[1]?.state).toBe("free");
    const even = world([lesson({ week_parity: "even" })]);
    expect(even.day(teacher, "2026-12-17").rooms[0]?.cells[1]?.state).toBe("lesson");
  });

  it("refuses what the server refuses", () => {
    const b = world([lesson({})]);
    const book = (
      who: typeof teacher | typeof student,
      date: string,
      slot: number,
      now = at("09:00"),
    ) => codeOf(() => b.book(who, { room_id: "r1", date, slot }, now));
    expect(book(student, "2026-12-18", 1)).toBe("403 forbidden");
    expect(book(teacher, "2026-12-17", 1, at("09:50"))).toBe("422 date_past");
    expect(book(teacher, "2026-12-16", 3)).toBe("422 date_past");
    expect(book(teacher, "2027-01-17", 1)).toBe("422 date_too_far");
    expect(book(teacher, "2026-12-17", 9)).toBe("422 slot_unknown");
    expect(book(teacher, "2026-12-17", 2)).toBe("409 slot_taken");
    expect(book(teacher, "2026-12-17", 3)).toBe("ok");
    expect(book(teacher, "2026-12-17", 3)).toBe("409 slot_taken");
    expect(
      codeOf(() => b.book(teacher, { room_id: "nope", date: "2026-12-18", slot: 1 }, at("09:00"))),
    ).toBe("404 not_found");
  });

  it("holds at most ten upcoming bookings, not counting pairs that are over", () => {
    const b = world();
    b.book(teacher, { room_id: "r1", date: "2026-12-17", slot: 1 }, at("08:00"));
    for (let day = 18; day < 18 + ACTIVE_LIMIT - 1; day++) {
      b.book(teacher, { room_id: "r1", date: `2026-12-${day}`, slot: 1 }, at("08:00"));
    }
    const next = { room_id: "r2", date: "2026-12-30", slot: 2 };
    expect(codeOf(() => b.book(teacher, next, at("08:00")))).toBe("409 too_many_bookings");
    // At 10:00 the first pair of today is over: it leaves the limit and "mine".
    expect(b.mine(teacher, at("10:00"))).toHaveLength(ACTIVE_LIMIT - 1);
    expect(codeOf(() => b.book(teacher, next, at("10:00")))).toBe("ok");
  });

  it("cancels one's own upcoming booking; the admin cancels anyone's; the past stays", () => {
    const b = world();
    const mine = b.book(teacher, { room_id: "r1", date: "2026-12-17", slot: 3 }, at("08:00"));
    expect(codeOf(() => b.cancel(curator, mine.id, at("09:00")))).toBe("404 not_found");
    expect(codeOf(() => b.cancel(student, mine.id, at("09:00")))).toBe("403 forbidden");
    expect(codeOf(() => b.cancel(teacher, mine.id, at("13:00")))).toBe("409 booking_past");
    expect(codeOf(() => b.cancel(admin, mine.id, at("09:00")))).toBe("ok");
    expect(b.day(teacher, "2026-12-17").rooms[0]?.cells[2]?.state).toBe("free");
    expect(codeOf(() => b.cancel(teacher, mine.id, at("09:00")))).toBe("404 not_found");
  });

  it("suggests free measured rooms that fit, the tightest first", () => {
    const b = world([lesson({ room: BIG, starts_at: "08:30", ends_at: "09:50" })]);
    expect(b.free("2026-12-17", 2, 25).map((r) => r.name)).toEqual(["101", "201"]);
    expect(b.free("2026-12-17", 2, 40).map((r) => r.name)).toEqual(["201"]);
    expect(b.free("2026-12-17", 1, 25).map((r) => r.name)).toEqual(["101"]);
    b.book(teacher, { room_id: "r1", date: "2026-12-17", slot: 2 }, at("08:00"));
    expect(b.free("2026-12-17", 2, 25).map((r) => r.name)).toEqual(["201"]);
  });

  it("flags a room with any booking, cancelled ones included: they're the audit trail", () => {
    const b = world();
    expect(b.hasAny("r1")).toBe(false);
    const mine = b.book(teacher, { room_id: "r1", date: "2026-12-17", slot: 1 }, at("08:00"));
    expect(b.hasAny("r1")).toBe(true);
    expect(b.hasAny("r2")).toBe(false);
    b.cancel(admin, mine.id, at("08:30"));
    expect(b.hasAny("r1")).toBe(true);
  });
});
