/** The rating rules of `services/api/app/ratings/rules.py` over the demo university (DF6). */

import type { RatingEntry } from "@nova/api-client";
import { GROUPS, STUDENTS, listGrades, type Student } from "./university";

export const MIN_GRADES = 3;
export const LOW_AVERAGE = 50;
const PODIUM_PLACES = 3;

export type Placed = Omit<RatingEntry, "photo" | "frame">;

/** Averages of the term by student, one decimal, only with enough grades for a place. */
function averages(termId: string, groupId?: string): Map<string, number> {
  const sums = new Map<string, { sum: number; count: number }>();
  for (const row of listGrades({ term_id: termId, group_id: groupId ?? null })) {
    const seen = sums.get(row.student_id) ?? { sum: 0, count: 0 };
    sums.set(row.student_id, { sum: seen.sum + row.points, count: seen.count + 1 });
  }
  return new Map(
    [...sums]
      .filter(([, { count }]) => count >= MIN_GRADES)
      .map(([id, { sum, count }]) => [id, Math.round((sum * 10) / count) / 10]),
  );
}

const byName = (a: Student, b: Student) => a.full_name.localeCompare(b.full_name);

/** Best first; equal averages share a place; students without a place last. */
export function groupRating(groupId: string, termId: string): Placed[] {
  const average = averages(termId, groupId);
  const members = STUDENTS.filter((s) => s.group_id === groupId).sort(byName);
  const ranked = members
    .filter((s) => average.has(s.id))
    .sort((a, b) => (average.get(b.id) ?? 0) - (average.get(a.id) ?? 0));
  const values = ranked.map((s) => average.get(s.id) ?? 0);
  const placed = ranked.map((s, i): Placed => {
    const own = values[i] ?? 0;
    const place = values.indexOf(own) + 1;
    return {
      student_id: s.id,
      full_name: s.full_name,
      place,
      average: own,
      podium: place <= PODIUM_PLACES && own >= LOW_AVERAGE,
      attention: own < LOW_AVERAGE,
      hidden: false,
    };
  });
  const waiting = members.filter((s) => !average.has(s.id));
  return [...placed, ...waiting.map((s) => blank(s, false))];
}

function blank(student: { id: string; full_name: string | null }, hidden: boolean): Placed {
  return {
    student_id: student.id,
    full_name: student.full_name,
    place: null,
    average: null,
    podium: false,
    attention: false,
    hidden,
  };
}

/** What a classmate gets: the podium and their own row, everyone else without results. */
export function asClassmate(rating: readonly Placed[], me: string): Placed[] {
  const shown = (row: Placed) => row.podium || row.student_id === me;
  const rest = rating
    .filter((row) => !shown(row))
    .map((row) => blank({ id: row.student_id, full_name: row.full_name }, true))
    .sort((a, b) => (a.full_name ?? "").localeCompare(b.full_name ?? ""));
  return [...rating.filter(shown), ...rest];
}

/** The best student (or several with equal averages) of one department in a term. */
export function departmentBest(departmentId: string, termId: string) {
  const groups = new Set(GROUPS.filter((g) => g.department_id === departmentId).map((g) => g.id));
  const average = averages(termId);
  const ranked = STUDENTS.filter(
    (s) => groups.has(s.group_id) && (average.get(s.id) ?? 0) >= LOW_AVERAGE,
  ).sort(byName);
  const top = Math.max(...ranked.map((s) => average.get(s.id) ?? 0));
  return ranked
    .filter((s) => average.get(s.id) === top)
    .map((student) => ({ student, average: top }));
}
