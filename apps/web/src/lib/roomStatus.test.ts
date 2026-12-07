import type { LessonOut } from "@nova/api-client";
import { describe, expect, it } from "vitest";
import { floorOf, lessonsOn, roomNow } from "./roomStatus";

function lesson(over: Partial<LessonOut>): LessonOut {
  return {
    id: "l1",
    term: { id: "t1", code: "T" },
    lesson_type: "practice",
    group: { id: "g1", code: "SE-24-1" },
    subject: { id: "s1", code: "ALG", name: "Алгоритмы" },
    teacher: { id: "p1", full_name: "Абенов Ерлан Маратович" },
    room: { id: "r1", name: "201", building_id: "b1", building_name: "Главный корпус" },
    weekday: 1,
    starts_at: "10:00",
    ends_at: "11:20",
    week_parity: "all",
    ...over,
  };
}

const TERM = { starts_on: "2026-09-01", ends_on: "2026-12-31" };

describe("lessonsOn", () => {
  it("keeps the weekday and the week's parity, nothing outside the term", () => {
    const all = [
      lesson({ id: "a" }),
      lesson({ id: "odd", week_parity: "odd" }),
      lesson({ id: "even", week_parity: "even" }),
      lesson({ id: "tue", weekday: 2 }),
    ];
    // 2026-12-07 is a Monday of week 15 (odd).
    expect(lessonsOn(all, TERM, "2026-12-07").map((l) => l.id)).toEqual(["a", "odd"]);
    expect(lessonsOn(all, TERM, "2027-01-04")).toEqual([]);
  });
});

describe("roomNow", () => {
  const today = [
    lesson({ id: "first" }),
    lesson({ id: "later", starts_at: "14:00", ends_at: "15:20" }),
  ];

  it("is busy during a class and says until when", () => {
    const now = roomNow("r1", today, 10 * 60 + 30);
    expect(now).toMatchObject({ status: "busy", until: "11:20" });
    expect(now.current?.id).toBe("first");
    expect(now.next?.id).toBe("later");
  });

  it("is 'soon' in the last 15 minutes", () => {
    expect(roomNow("r1", today, 11 * 60 + 5).status).toBe("soon");
  });

  it("is free between classes, with the next start as the change", () => {
    expect(roomNow("r1", today, 12 * 60)).toMatchObject({ status: "free", until: "14:00" });
    expect(roomNow("other", today, 10 * 60 + 30).status).toBe("free");
  });
});

describe("floorOf", () => {
  it("reads the floor off the door number", () => {
    expect(floorOf("204")).toBe(2);
    expect(floorOf("1102")).toBe(11);
    expect(floorOf("L1")).toBe(1);
    expect(floorOf("12")).toBe(1);
  });
});
