import type { GradeOut, LessonOut, TermOut } from "@nova/api-client";
import { describe, expect, it } from "vitest";
import { findNextLesson, gapOf, lessonsThisWeek, pairsOf } from "./teacherData";

const term: TermOut = {
  id: "t1",
  code: "F",
  name: "Fall",
  starts_on: "2026-09-01",
  ends_on: "2026-12-31",
  weeks: 18,
  week: null,
};

function lesson(id: string, over: Partial<LessonOut> = {}): LessonOut {
  return {
    id,
    term: { id: "t1", code: "F" },
    lesson_type: "practice",
    group: { id: "g1", code: "SE-24-1" },
    subject: { id: "s1", code: "ALG", name: "Algorithms" },
    teacher: { id: "p1", full_name: "T" },
    room: null,
    weekday: 1,
    starts_at: "10:00",
    ends_at: "11:20",
    week_parity: "all",
    ...over,
  };
}

const MONDAY = "2026-12-07";

describe("findNextLesson", () => {
  const lessons = [lesson("a"), lesson("b", { starts_at: "13:00", ends_at: "14:20" })];

  it("marks the lesson that is on and counts to its end", () => {
    const next = findNextLesson(lessons, term, MONDAY, 10 * 60 + 30);
    expect(next).toMatchObject({ current: true, minutes: 50, daysAhead: 0 });
    expect(next?.lesson.id).toBe("a");
  });

  it("counts to the start of the next lesson today", () => {
    const next = findNextLesson(lessons, term, MONDAY, 12 * 60);
    expect(next).toMatchObject({ current: false, minutes: 60 });
    expect(next?.lesson.id).toBe("b");
  });

  it("moves to the next day with a lesson when today is over", () => {
    const week = [...lessons, lesson("c", { weekday: 3 })];
    const next = findNextLesson(week, term, MONDAY, 20 * 60);
    expect(next).toMatchObject({ daysAhead: 2, date: "2026-12-09", current: false });
    expect(next?.lesson.id).toBe("c");
  });

  it("is null when nothing is scheduled in the coming week", () => {
    expect(findNextLesson([], term, MONDAY, 0)).toBeNull();
  });
});

describe("lessonsThisWeek", () => {
  it("counts Monday to Sunday of the week, skipping the other parity", () => {
    // 2026-12-07 is week 15 (odd).
    const lessons = [
      lesson("a"),
      lesson("b", { weekday: 5 }),
      lesson("c", { week_parity: "even" }),
    ];
    expect(lessonsThisWeek(lessons, term, "2026-12-09")).toBe(2);
  });
});

describe("gapOf", () => {
  const [pair] = pairsOf([lesson("a")]);
  if (!pair) throw new Error("no pair");
  const members = [
    { id: "s1", full_name: "A", login: null },
    { id: "s2", full_name: "B", login: null },
  ];
  const grade = (studentId: string, heldOn: string): GradeOut => ({
    id: `${studentId}${heldOn}`,
    student_id: studentId,
    group_id: "g1",
    term_id: "t1",
    subject_id: "s1",
    kind: "class",
    lesson_id: "a",
    held_on: heldOn,
    points: 10,
    updated_at: "2026-12-01T00:00:00Z",
  });

  it("counts empty cells of past classes only and names the earliest date", () => {
    // Mondays before 2026-12-07 in the term: many; grade everything but two cells.
    const all: GradeOut[] = [];
    for (let day = 7; day <= 30; day += 7)
      all.push(grade("s1", `2026-11-${String(day).padStart(2, "0")}`));
    const gap = gapOf(pair, [lesson("a")], term, members, all, MONDAY);
    expect(gap?.empty).toBeGreaterThan(0);
    expect(gap?.since).toBe("2026-09-07");
  });

  it("is null when every cell has a grade", () => {
    const single = { ...term, starts_on: "2026-12-01" };
    const full = [grade("s1", "2026-12-07"), grade("s2", "2026-12-07")];
    // Today is the 14th: only the 7th is past.
    expect(gapOf(pair, [lesson("a")], single, members, full, "2026-12-14")).toBeNull();
  });
});
