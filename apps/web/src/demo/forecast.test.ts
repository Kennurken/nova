import { describe, expect, it } from "vitest";
import { subjectForecasts } from "./forecast";
import {
  GROUPS,
  LESSONS,
  STUDENTS,
  TERMS,
  groupByCode,
  ready,
  saveGrade,
  type Actor,
} from "./university";

/** Unwraps a value the test just asserted is there, instead of a `!` assertion. */
function required<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`expected ${what}`);
  return value;
}

async function fixture() {
  await ready;
  const group = required(groupByCode("SE-24-1"), "SE-24-1");
  const lesson = required(
    LESSONS.find(
      (l) => l.group.id === group.id && l.subject.code === "ALG" && l.lesson_type === "practice",
    ),
    "ALG practice of SE-24-1",
  );
  const student = required(
    STUDENTS.find((s) => s.group_id === group.id),
    "a student of SE-24-1",
  );
  const term = required(
    TERMS.find((t) => t.code === "2026-FALL"),
    "the fall term",
  );
  const actor: Actor = { id: "teacher-fixture", fullName: "Тестов Тест", role: "teacher" };
  return { group, lesson, student, term, actor };
}

describe("subjectForecasts (DF9)", () => {
  it("lists every subject of the group's timetable, graded or not", async () => {
    const { group, term } = await fixture();
    const other = required(
      GROUPS.find((g) => g.id === group.id),
      "the group",
    );
    const subjects = subjectForecasts("nobody-yet", other.id, term.id);
    expect(subjects.length).toBeGreaterThan(0);
    expect(subjects.every((s) => s.admission === null && s.needed.length === 0)).toBe(true);
  });

  it("computes the admission and what each letter needs, with the exam still open", async () => {
    const { lesson, student, term, actor } = await fixture();
    await saveGrade(
      {
        studentId: student.id,
        subjectId: lesson.subject.id,
        termId: term.id,
        kind: "midterm1",
        lessonId: null,
        heldOn: null,
        points: 70,
      },
      actor,
      null,
    );
    await saveGrade(
      {
        studentId: student.id,
        subjectId: lesson.subject.id,
        termId: term.id,
        kind: "midterm2",
        lessonId: null,
        heldOn: null,
        points: 80,
      },
      actor,
      null,
    );
    const subjects = subjectForecasts(student.id, lesson.group.id, term.id);
    const alg = required(
      subjects.find((s) => s.subject_id === lesson.subject.id),
      "the ALG forecast",
    );
    expect(alg.midterm1).toBe(70);
    expect(alg.midterm2).toBe(80);
    expect(alg.admission).toBe(75);
    expect(alg.admitted).toBe(true);
    expect(alg.exam).toBeNull();
    expect(alg.final).toBeNull();
    expect(alg.letter).toBeNull();
    const need = (letter: string) =>
      required(
        alg.needed.find((n) => n.letter === letter),
        letter,
      ).exam;
    expect(need("D")).toBe(50); // already above the pass mark at the lowest exam score
    expect(need("C")).toBe(50); // 0.6*75 + 0.4*50 = 65
    expect(need("B+")).toBe(100); // 0.6*75 + 0.4*100 = 85, exactly the ceiling
    expect(need("A")).toBeNull(); // 95 is out of reach no matter the exam
  });

  it("closes the forecast and gives the final score and letter once the exam is set", async () => {
    const { lesson, student, term, actor } = await fixture();
    for (const [kind, points] of [
      ["midterm1", 70],
      ["midterm2", 80],
      ["exam", 90],
    ] as const) {
      await saveGrade(
        {
          studentId: student.id,
          subjectId: lesson.subject.id,
          termId: term.id,
          kind,
          lessonId: null,
          heldOn: null,
          points,
        },
        actor,
        null,
      );
    }
    const subjects = subjectForecasts(student.id, lesson.group.id, term.id);
    const alg = required(
      subjects.find((s) => s.subject_id === lesson.subject.id),
      "the ALG forecast",
    );
    expect(alg.exam).toBe(90);
    // 0.6*75 + 0.4*90 = 81.0 -> B (80 to 84.9).
    expect(alg.final).toBe(81);
    expect(alg.letter).toBe("B");
  });
});
