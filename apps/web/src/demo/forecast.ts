/**
 * The final-grade forecast of `services/api/app/grades/final.py` over the demo
 * university (DF9): same weights, pass mark and letter scale, same arithmetic — borrowed
 * straight from `@nova/api-client` (`finalScore`, `letterFor`), the pure functions the
 * exam slider itself calls, so the demo can never drift from what the web computes live.
 */

import {
  finalScore,
  letterFor,
  type ExamNeed,
  type GradeScale,
  type SubjectForecast,
} from "@nova/api-client";
import { LESSONS, listGrades, SUBJECTS, type MilestoneKind } from "./university";

export const PASS_MARK = 50;

/** Best first, F last from 0 — `final.LETTERS` in the API. */
export const SCALE: GradeScale = {
  admission_weight: 0.6,
  exam_weight: 0.4,
  pass_mark: PASS_MARK,
  letters: [
    { letter: "A", from_score: 95 },
    { letter: "A-", from_score: 90 },
    { letter: "B+", from_score: 85 },
    { letter: "B", from_score: 80 },
    { letter: "B-", from_score: 75 },
    { letter: "C+", from_score: 70 },
    { letter: "C", from_score: 65 },
    { letter: "C-", from_score: 60 },
    { letter: "D+", from_score: 55 },
    { letter: "D", from_score: 50 },
    { letter: "F", from_score: 0 },
  ],
};

const PASSING = SCALE.letters.filter((letter) => letter.from_score >= PASS_MARK);

/**
 * For every passing letter, the lowest whole exam score that reaches it (or better).
 * Walks every score instead of inverting the formula, same reason as the API: rounding
 * can never make this one point off from what `finalScore` will actually give.
 */
function neededFor(admission: number): ExamNeed[] {
  if (admission < PASS_MARK)
    return PASSING.map((letter) => ({ letter: letter.letter, exam: null }));
  const reach = new Map<string, number>();
  for (let exam = PASS_MARK; exam <= 100; exam += 1) {
    const score = finalScore(SCALE, admission, exam);
    for (const letter of PASSING) {
      if (score >= letter.from_score && !reach.has(letter.letter)) reach.set(letter.letter, exam);
    }
  }
  return PASSING.map((letter) => ({
    letter: letter.letter,
    exam: reach.get(letter.letter) ?? null,
  }));
}

/** Every subject the group has in the term, with the student's midterms, exam and forecast. */
export function subjectForecasts(
  studentId: string,
  groupId: string,
  termId: string,
): SubjectForecast[] {
  const subjectIds = new Set(
    LESSONS.filter((l) => l.group.id === groupId && l.term.id === termId).map((l) => l.subject.id),
  );
  const names = new Map(SUBJECTS.map((s) => [s.id, s.name]));
  const milestones = new Map<string, Partial<Record<MilestoneKind, number>>>();
  for (const row of listGrades({ student_id: studentId, term_id: termId })) {
    if (row.kind === "class") continue;
    const bucket = milestones.get(row.subject_id) ?? {};
    bucket[row.kind] = row.points;
    milestones.set(row.subject_id, bucket);
  }
  return [...subjectIds]
    .map((id): SubjectForecast => {
      const m = milestones.get(id) ?? {};
      const midterm1 = m.midterm1 ?? null;
      const midterm2 = m.midterm2 ?? null;
      // Exact: an integer sum divided by 2 is always a whole number or a half, no rounding.
      const admission = midterm1 !== null && midterm2 !== null ? (midterm1 + midterm2) / 2 : null;
      const exam = m.exam ?? null;
      const final = admission !== null && exam !== null ? finalScore(SCALE, admission, exam) : null;
      const letter = admission !== null && exam !== null ? letterFor(SCALE, admission, exam) : null;
      return {
        subject_id: id,
        subject_name: names.get(id) ?? "",
        midterm1,
        midterm2,
        admission,
        admitted: admission !== null && admission >= PASS_MARK,
        exam,
        final,
        letter,
        needed: admission === null ? [] : neededFor(admission),
      };
    })
    .sort(
      (a, b) =>
        a.subject_name.localeCompare(b.subject_name) || a.subject_id.localeCompare(b.subject_id),
    );
}
