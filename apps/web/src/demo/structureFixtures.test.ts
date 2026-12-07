import { describe, expect, it } from "vitest";
import {
  GROUP,
  LESSON,
  SUBJECT,
  TERM,
  gradeHistory,
  listGrades,
  members,
  setClassGrade,
} from "./structureFixtures";

const TEACHER = { id: "teacher-1", fullName: "Абенов Ерлан Маратович", role: "teacher" };

/** Unwraps a value the test just asserted is there, instead of a `!` assertion. */
function required<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`expected ${what}`);
  return value;
}

describe("seed data", () => {
  it("isn't empty: the demo table has something to show on first load", () => {
    const rows = listGrades({ group_id: GROUP.id, subject_id: SUBJECT.id, term_id: TERM.id });
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row.kind).toBe("class");
  });

  it("gives the corrected seed grade a two-event history", () => {
    const corrected = required(
      listGrades({}).find((row) => row.points === 92),
      "seeded 92-point grade",
    );
    const history = required(gradeHistory(corrected.id), "its history");
    expect(history.events).toHaveLength(2);
    expect(history.events[0]).toMatchObject({ old_points: null, new_points: 78 });
    expect(history.events[1]).toMatchObject({ old_points: 78, new_points: 92 });
  });
});

describe("setClassGrade", () => {
  it("is a no-op when the points don't change: no new event", () => {
    const student = required(members()[0], "a seeded student");
    const first = setClassGrade(student.id, LESSON.id, "2026-09-08", 50, TEACHER, null);
    const before = required(gradeHistory(first.id), "history").events.length;
    setClassGrade(student.id, LESSON.id, "2026-09-08", 50, TEACHER, null);
    expect(required(gradeHistory(first.id), "history").events).toHaveLength(before);
  });

  it("records old and new points, and the reason, on a correction", () => {
    const second = required(members()[1], "a second seeded student");
    const created = setClassGrade(second.id, LESSON.id, "2026-10-06", 60, TEACHER, null);
    setClassGrade(second.id, LESSON.id, "2026-10-06", 75, TEACHER, "retest");
    const events = required(gradeHistory(created.id), "history").events;
    expect(events.at(-1)).toMatchObject({ old_points: 60, new_points: 75, reason: "retest" });
  });
});
