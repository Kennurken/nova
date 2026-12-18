/**
 * The early signal of `services/api/app/ratings/signals.py` over the demo university
 * (DF9): whose average fell, by the same numbers the student sees in their own journal
 * (`recentChange` in `apps/web/src/routes/grades/gradeStats.ts`). Kept free-standing
 * rather than importing that function, so `demo/` never depends on `routes/`.
 */

import { addDaysIso } from "../lib/weeks";
import { listGrades, studentById, type GradeRow } from "./university";

export const RECENT_DAYS = 28;
export const ENOUGH = 3;
export const DROP_POINTS = 10;

/** The columns `changeOf` and `signalsOf` need of a grade, no more. */
type GradePoint = Pick<GradeRow, "student_id" | "kind" | "held_on" | "points">;

function mean(points: readonly number[]): number {
  return Math.round((points.reduce((sum, p) => sum + p, 0) / points.length) * 10) / 10;
}

interface Change {
  recent: number;
  before: number;
  drop: number;
}

/** One student's class grades of a term, the last `RECENT_DAYS` against everything before. */
function changeOf(rows: readonly GradePoint[]): Change | null {
  const dated = rows.filter((row) => row.kind === "class" && row.held_on);
  if (dated.length === 0) return null;
  const last = dated.reduce((a, row) => ((row.held_on ?? "") > a ? (row.held_on ?? "") : a), "");
  const from = addDaysIso(last, 1 - RECENT_DAYS);
  const recent = dated.filter((row) => (row.held_on ?? "") >= from).map((row) => row.points);
  const before = dated.filter((row) => (row.held_on ?? "") < from).map((row) => row.points);
  if (recent.length < ENOUGH || before.length < ENOUGH) return null;
  const recentAverage = mean(recent);
  const beforeAverage = mean(before);
  return {
    recent: recentAverage,
    before: beforeAverage,
    drop: Math.round((beforeAverage - recentAverage) * 10) / 10,
  };
}

export interface SignalRow {
  student_id: string;
  full_name: string | null;
  recent: number;
  before: number;
  drop: number;
}

/**
 * The rows-to-signals arithmetic on its own, same shape as `signals()` in
 * `app/ratings/signals.py`: pure, so a test can feed it fabricated grades instead of
 * going through the seeded demo university.
 */
export function signalsOf(
  students: readonly { id: string; full_name: string | null }[],
  grades: readonly GradePoint[],
): SignalRow[] {
  const byStudent = new Map<string, GradePoint[]>();
  for (const row of grades) {
    byStudent.set(row.student_id, [...(byStudent.get(row.student_id) ?? []), row]);
  }
  const found: SignalRow[] = [];
  for (const student of students) {
    const change = changeOf(byStudent.get(student.id) ?? []);
    if (change && change.drop >= DROP_POINTS) {
      found.push({
        student_id: student.id,
        full_name: student.full_name,
        recent: change.recent,
        before: change.before,
        drop: change.drop,
      });
    }
  }
  return found.sort(
    (a, b) =>
      b.drop - a.drop ||
      (a.full_name ?? "").localeCompare(b.full_name ?? "") ||
      a.student_id.localeCompare(b.student_id),
  );
}

/** Students of the group whose recent average fell by `DROP_POINTS` or more, biggest first. */
export function groupSignals(groupId: string, termId: string): SignalRow[] {
  const grades = listGrades({ group_id: groupId, term_id: termId });
  const students = [...new Set(grades.map((row) => row.student_id))].map((id) => ({
    id,
    full_name: studentById(id)?.full_name ?? null,
  }));
  return signalsOf(students, grades);
}
