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
  const short = { ...term, starts_on: "2026-11-30" };

  it("counts past class days nobody was graded on and names the earliest", () => {
    // Mondays 2026-11-30 and 12-07 are past on the 14th; only the 7th has a grade.
    const gap = gapOf(pair, [lesson("a")], short, [grade("s1", "2026-12-07")], "2026-12-14");
    expect(gap).toMatchObject({ unfilled: 1, since: "2026-11-30" });
  });

  it("does not count a day as a gap when only some students were graded", () => {
    const grades = [grade("s1", "2026-11-30"), grade("s2", "2026-12-07")];
    expect(gapOf(pair, [lesson("a")], short, grades, "2026-12-14")).toBeNull();
  });

  it("never counts a lecture day: lectures carry no class grades", () => {
    const lecture = lesson("l", { lesson_type: "lecture", weekday: 3 });
    const grades = [grade("s1", "2026-11-30"), grade("s1", "2026-12-07")];
    expect(gapOf(pair, [lesson("a"), lecture], short, grades, "2026-12-14")).toBeNull();
  });

  it("ignores today and later days", () => {
    expect(gapOf(pair, [lesson("a")], short, [], "2026-11-30")).toBeNull();
  });
});
