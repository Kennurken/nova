import { describe, expect, it } from "vitest";
import { addDaysIso } from "../lib/weeks";
import { DROP_POINTS, ENOUGH, RECENT_DAYS, signalsOf } from "./signals";

const LAST = "2026-12-01";
const EDGE = addDaysIso(LAST, -(RECENT_DAYS - 1)); // the oldest date still "recent"
const beforeWindow = addDaysIso(EDGE, -1); // one day earlier than the edge: outside the window

function classGrade(studentId: string, heldOn: string, points: number) {
  return { student_id: studentId, kind: "class" as const, held_on: heldOn, points };
}

describe("signalsOf (DF9)", () => {
  it("matches the server's constants", () => {
    expect(RECENT_DAYS).toBe(28);
    expect(ENOUGH).toBe(3);
    expect(DROP_POINTS).toBe(10);
  });

  it("flags a student whose recent average fell by 10 or more, biggest drop first", () => {
    const students = [
      { id: "big-drop", full_name: "Биг Дропов" },
      { id: "small-drop", full_name: "Смол Дропов" },
    ];
    const grades = [
      // "big-drop": before 80, recent 60 -> drop 20.
      classGrade("big-drop", beforeWindow, 80),
      classGrade("big-drop", beforeWindow, 80),
      classGrade("big-drop", beforeWindow, 80),
      classGrade("big-drop", LAST, 60),
      classGrade("big-drop", LAST, 60),
      classGrade("big-drop", LAST, 60),
      // "small-drop": before 70, recent 65 -> drop 5, under the threshold.
      classGrade("small-drop", beforeWindow, 70),
      classGrade("small-drop", beforeWindow, 70),
      classGrade("small-drop", beforeWindow, 70),
      classGrade("small-drop", LAST, 65),
      classGrade("small-drop", LAST, 65),
      classGrade("small-drop", LAST, 65),
    ];
    const found = signalsOf(students, grades);
    expect(found).toEqual([
      { student_id: "big-drop", full_name: "Биг Дропов", before: 80, recent: 60, drop: 20 },
    ]);
  });

  it("needs at least ENOUGH grades on each side of the window", () => {
    const students = [{ id: "s", full_name: "Студентов" }];
    const grades = [
      classGrade("s", beforeWindow, 90),
      classGrade("s", beforeWindow, 90),
      // Only 2 grades before the window: one short of ENOUGH.
      classGrade("s", LAST, 60),
      classGrade("s", LAST, 60),
      classGrade("s", LAST, 60),
    ];
    expect(signalsOf(students, grades)).toEqual([]);
  });

  it("counts only class grades, not midterms or the exam", () => {
    const students = [{ id: "s", full_name: "Студентов" }];
    const grades = [
      { student_id: "s", kind: "midterm1" as const, held_on: null, points: 95 },
      { student_id: "s", kind: "exam" as const, held_on: null, points: 95 },
      classGrade("s", beforeWindow, 70),
      classGrade("s", beforeWindow, 70),
      classGrade("s", beforeWindow, 70),
      classGrade("s", LAST, 68),
      classGrade("s", LAST, 68),
      classGrade("s", LAST, 68),
    ];
    // The milestones are ignored: only a 2-point drop among class grades, under the threshold.
    expect(signalsOf(students, grades)).toEqual([]);
  });

  it("includes a grade exactly RECENT_DAYS before the last one in the recent window", () => {
    const students = [{ id: "s", full_name: "Студентов" }];
    const grades = [
      classGrade("s", beforeWindow, 90),
      classGrade("s", beforeWindow, 90),
      classGrade("s", beforeWindow, 90),
      // EDGE is RECENT_DAYS - 1 days before LAST: the oldest date the window still covers.
      classGrade("s", EDGE, 70),
      classGrade("s", LAST, 70),
      classGrade("s", LAST, 70),
    ];
    expect(signalsOf(students, grades)).toEqual([
      { student_id: "s", full_name: "Студентов", before: 90, recent: 70, drop: 20 },
    ]);
  });
});
