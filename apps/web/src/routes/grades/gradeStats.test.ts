import type { GradeOut, LessonOut } from "@nova/api-client";
import { describe, expect, it } from "vitest";
import { mean, recentChange, subjectRecords, weeklyAverages } from "./gradeStats";

const term = { starts_on: "2026-09-01", ends_on: "2026-12-31" };
let serial = 0;
const grade = (points: number, over: Partial<GradeOut> = {}): GradeOut => ({
  id: `g${(serial += 1)}`,
  student_id: "me",
  group_id: "g",
  term_id: "t",
  subject_id: "alg",
  kind: "class",
  lesson_id: "l",
  held_on: "2026-09-02",
  points,
  updated_at: "",
  ...over,
});

describe("grade statistics", () => {
  it("has no average without grades", () => {
    expect(mean([])).toBeNull();
    expect(mean([50, 71])).toBe(60.5);
  });

  it("averages class grades by education week and leaves milestones out", () => {
    const points = weeklyAverages(
      [
        grade(90, { held_on: "2026-09-15" }),
        grade(60),
        grade(80, { held_on: "2026-09-04" }),
        grade(10, { kind: "midterm1", held_on: null }),
      ],
      term,
    );
    expect(points).toEqual([
      { week: 1, average: 70, count: 2 },
      { week: 3, average: 90, count: 1 },
    ]);
  });

  it("compares the last four weeks with everything before, given enough grades", () => {
    const early = [60, 60, 60].map((p) => grade(p, { held_on: "2026-09-10" }));
    const late = [70, 80, 90].map((p) => grade(p, { held_on: "2026-11-20" }));
    expect(recentChange([...early, ...late])).toEqual({ recent: 80, before: 60 });
    expect(recentChange([...early, ...late.slice(1)])).toBeNull();
    expect(recentChange([])).toBeNull();
  });

  it("keeps a subject of the timetable that has no grades yet", () => {
    const lesson = (id: string, name: string) =>
      ({
        subject: { id, code: id, name },
        teacher: { id: "p", full_name: "Абенов Е." },
      }) as LessonOut;
    const records = subjectRecords(
      [grade(40), grade(60, { kind: "exam", held_on: null })],
      [lesson("web", "Веб"), lesson("alg", "Алгоритмы"), lesson("alg", "Алгоритмы")],
      [],
      "ru",
    );
    expect(records.map((r) => [r.name, r.average, r.teachers])).toEqual([
      ["Алгоритмы", 50, ["Абенов Е."]],
      ["Веб", null, ["Абенов Е."]],
    ]);
    expect(records[0]?.milestones.exam?.points).toBe(60);
    expect(records[0]?.classes).toHaveLength(1);
  });
});
