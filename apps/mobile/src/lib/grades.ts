/** The numbers of a student's own journal, counted like the site's `gradeStats.ts`. */
import type { GradeOut, LessonOut, SubjectOut } from "@nova/api-client";
import { educationWeek, type TermDates } from "./time";

/** Under this many points of 100 a grade is marked as low. */
export const LOW_SCORE = 50;

export const mean = (points: readonly number[]) =>
  points.length === 0 ? null : points.reduce((sum, p) => sum + p, 0) / points.length;

export interface WeekPoint {
  week: number;
  average: number;
}

export function weeklyAverages(grades: readonly GradeOut[], term: TermDates): WeekPoint[] {
  const byWeek = new Map<number, number[]>();
  for (const grade of grades) {
    if (grade.kind !== "class" || !grade.held_on) continue;
    const week = educationWeek(term, grade.held_on)?.number;
    if (week !== undefined) byWeek.set(week, [...(byWeek.get(week) ?? []), grade.points]);
  }
  return [...byWeek]
    .sort(([a], [b]) => a - b)
    .map(([week, points]) => ({ week, average: mean(points) ?? 0 }));
}

export interface SubjectRecord {
  id: string;
  name: string;
  average: number | null;
  milestones: GradeOut[];
  /** Class grades, newest first. */
  classes: GradeOut[];
}

const MILESTONES = ["midterm1", "midterm2", "exam"];

/** One record per subject of the timetable, with or without grades yet. */
export function subjectRecords(
  grades: readonly GradeOut[],
  lessons: readonly LessonOut[],
  subjects: readonly SubjectOut[],
): SubjectRecord[] {
  const names = new Map(subjects.map((s) => [s.id, s.name]));
  for (const lesson of lessons) names.set(lesson.subject.id, lesson.subject.name);
  const ids = new Set([...lessons.map((l) => l.subject.id), ...grades.map((g) => g.subject_id)]);
  return [...ids]
    .map((id) => {
      const own = grades.filter((g) => g.subject_id === id);
      return {
        id,
        name: names.get(id) ?? "",
        average: mean(own.map((g) => g.points)),
        milestones: own
          .filter((g) => g.kind !== "class")
          .sort((a, b) => MILESTONES.indexOf(a.kind) - MILESTONES.indexOf(b.kind)),
        classes: own
          .filter((g) => g.kind === "class")
          .sort((a, b) => (b.held_on ?? "").localeCompare(a.held_on ?? "")),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
