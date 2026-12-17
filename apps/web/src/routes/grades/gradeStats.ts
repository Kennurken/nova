import type { GradeOut, LessonOut, MilestoneKind, SubjectOut, TermOut } from "@nova/api-client";
import { addDaysIso, educationWeek } from "../../lib/weeks";

/** The numbers of a student's own journal (DF4). Pure: every one comes from grades on screen. */

export function mean(points: readonly number[]): number | null {
  return points.length === 0 ? null : points.reduce((sum, p) => sum + p, 0) / points.length;
}

const pointsOf = (grades: readonly GradeOut[]) => grades.map((grade) => grade.points);

export interface WeekPoint {
  week: number;
  average: number;
  count: number;
}

/** Average of the class grades of each education week that has any, in order. */
export function weeklyAverages(
  grades: readonly GradeOut[],
  term: Pick<TermOut, "starts_on" | "ends_on">,
): WeekPoint[] {
  const byWeek = new Map<number, number[]>();
  for (const grade of grades) {
    if (grade.kind !== "class" || !grade.held_on) continue;
    const week = educationWeek(term.starts_on, term.ends_on, grade.held_on)?.number;
    if (week === undefined) continue;
    byWeek.set(week, [...(byWeek.get(week) ?? []), grade.points]);
  }
  return [...byWeek]
    .sort(([a], [b]) => a - b)
    .map(([week, points]) => ({ week, average: mean(points) ?? 0, count: points.length }));
}

/** A change is named only with at least this many grades on each side of it. */
const ENOUGH = 3;
const RECENT_DAYS = 28;

/** Class grades of the four weeks up to the last one against everything before them. */
export function recentChange(
  grades: readonly GradeOut[],
): { recent: number; before: number } | null {
  const dated = grades.filter((grade) => grade.kind === "class" && grade.held_on);
  const last = dated.map((grade) => grade.held_on ?? "").reduce((a, b) => (a > b ? a : b), "");
  if (!last) return null;
  const from = addDaysIso(last, 1 - RECENT_DAYS);
  const recent = dated.filter((grade) => (grade.held_on ?? "") >= from);
  const before = dated.filter((grade) => (grade.held_on ?? "") < from);
  if (recent.length < ENOUGH || before.length < ENOUGH) return null;
  return { recent: mean(pointsOf(recent)) ?? 0, before: mean(pointsOf(before)) ?? 0 };
}

export interface SubjectRecord {
  id: string;
  name: string;
  teachers: string[];
  average: number | null;
  /** Class grades, newest first. */
  classes: GradeOut[];
  milestones: Partial<Record<MilestoneKind, GradeOut>>;
}

/** One record per subject of the student's timetable, with or without grades yet. */
export function subjectRecords(
  grades: readonly GradeOut[],
  lessons: readonly LessonOut[],
  subjects: readonly SubjectOut[],
  locale: string,
): SubjectRecord[] {
  const names = new Map(subjects.map((subject) => [subject.id, subject.name]));
  const ids = new Set([...lessons.map((l) => l.subject.id), ...grades.map((g) => g.subject_id)]);
  return [...ids]
    .map((id): SubjectRecord => {
      const own = grades.filter((grade) => grade.subject_id === id);
      const taught = lessons.filter((lesson) => lesson.subject.id === id);
      const milestones: SubjectRecord["milestones"] = {};
      for (const grade of own) if (grade.kind !== "class") milestones[grade.kind] = grade;
      return {
        id,
        name: taught[0]?.subject.name ?? names.get(id) ?? "",
        teachers: [...new Set(taught.map((l) => l.teacher.full_name ?? "").filter(Boolean))],
        average: mean(pointsOf(own)),
        classes: own
          .filter((grade) => grade.kind === "class")
          .sort((a, b) => (b.held_on ?? "").localeCompare(a.held_on ?? "")),
        milestones,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, locale));
}
