/**
 * The demo grade rules, the same as `services/api/app/demo/grades.py` (DEMO-P2).
 *
 * The demo university has tens of thousands of grades: too many to ship in the bundle,
 * so the browser computes them from the rules the seed uses. The fixture carries
 * `grades_check` (counts and the sum of points per term up to `grades_until`) and a
 * test here recomputes it, so the two implementations cannot drift apart unnoticed.
 *
 * The hash is FNV-1a 32 over the UTF-8 parts joined by `|`, then the murmur3
 * finaliser: cheap, and the same in Python and TypeScript.
 */

import { addDaysIso, educationWeek, weekStart } from "../lib/weeks";

export type MilestoneKind = "midterm1" | "midterm2" | "exam";

export interface GradeRuleSettings {
  graded_share: number;
  graded_types: string[];
  midterm1_week: number;
  midterm2_week: number;
}

const encoder = new TextEncoder();

export function hashParts(...parts: (string | number)[]): number {
  let h = 0x811c9dc5;
  for (const byte of encoder.encode(parts.join("|"))) {
    h = Math.imul(h ^ byte, 0x01000193) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

const STRUGGLING_SHARE = 8;

/** The student's usual points: 50 to 95, and 35 to 44 for the few who fall behind. */
export function level(login: string): number {
  if (hashParts("struggling", login) % 100 < STRUGGLING_SHARE) {
    return 35 + (hashParts("level", login) % 10);
  }
  return 50 + (hashParts("level", login) % 46);
}

/** Points of one grade: the student's level plus or minus up to 15, within 0-100. */
export function points(login: string, ...key: (string | number)[]): number {
  const spread = (hashParts("points", login, ...key) % 31) - 15;
  return Math.max(0, Math.min(100, level(login) + spread));
}

/** Whether the student got a grade in this class (absent, not asked, ...). */
export function gradedInClass(
  rules: GradeRuleSettings,
  login: string,
  ...key: (string | number)[]
): boolean {
  return hashParts("graded", login, ...key) % 100 < rules.graded_share;
}

/** Every date a lesson was held in its term, up to `until` inclusive. */
export function classDays(
  rules: GradeRuleSettings,
  lesson: { weekday: number; week_parity: string; lesson_type: string },
  startsOn: string,
  endsOn: string,
  until: string,
): string[] {
  if (!rules.graded_types.includes(lesson.lesson_type)) return [];
  const last = endsOn < until ? endsOn : until;
  const days: string[] = [];
  for (
    let day = addDaysIso(weekStart(startsOn), lesson.weekday - 1);
    day <= last;
    day = addDaysIso(day, 7)
  ) {
    const week = educationWeek(startsOn, endsOn, day);
    if (week && (lesson.week_parity === "all" || lesson.week_parity === week.parity)) {
      days.push(day);
    }
  }
  return days;
}

function weekOver(startsOn: string, week: number, until: string): boolean {
  return addDaysIso(weekStart(startsOn), week * 7 - 1) <= until;
}

/** The milestone kinds of a term that have grades by `until`, in order. */
export function milestonesDue(
  rules: GradeRuleSettings,
  startsOn: string,
  endsOn: string,
  until: string,
): MilestoneKind[] {
  const due: MilestoneKind[] = [];
  if (weekOver(startsOn, rules.midterm1_week, until)) due.push("midterm1");
  if (weekOver(startsOn, rules.midterm2_week, until)) due.push("midterm2");
  if (endsOn <= until) due.push("exam");
  return due;
}

/** The day a milestone reads as set: the Sunday after its week, the exam at term end. */
export function milestoneDay(
  rules: GradeRuleSettings,
  startsOn: string,
  endsOn: string,
  kind: MilestoneKind,
): string {
  if (kind === "exam") return endsOn;
  const week = kind === "midterm1" ? rules.midterm1_week : rules.midterm2_week;
  return addDaysIso(weekStart(startsOn), week * 7 - 1);
}
