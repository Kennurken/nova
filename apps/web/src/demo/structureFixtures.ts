/**
 * The small slice of `/structure/*` and `/grades/*` the grades journal (DEMO-U3) reads
 * in demo mode: one term, one group, one subject, one weekly lesson, the two students
 * from `accounts.ts`, and a few grades already on the books so the screen isn't empty.
 *
 * Dates match `services/api/app/demo/data.py`'s `TERM` so a presenter who also has the
 * real `seed-demo` backend running sees the same academic calendar either way.
 */

import { DEMO_ACCOUNTS } from "./accounts";
import { accountId, uuidFor } from "./ids";
import { occurrencesOf, todayIso } from "../lib/weeks";

export const TERM = {
  id: uuidFor("term:2026-fall"),
  code: "2026-fall",
  name: "Осенний семестр 2026",
  starts_on: "2026-09-01",
  ends_on: "2026-12-31",
};

const DEPARTMENT_ID = uuidFor("department:SE");

export const GROUP = {
  id: uuidFor("group:SE-24-1"),
  code: "SE-24-1",
  department_id: DEPARTMENT_ID,
};

export const SUBJECT = {
  id: uuidFor("subject:ALG"),
  code: "ALG",
  name: "Алгоритмы и структуры данных",
  department_id: DEPARTMENT_ID,
};

const TEACHER_LOGIN = "t.abenov";

export const LESSON = {
  id: uuidFor("lesson:SE-24-1:ALG:practice"),
  lesson_type: "practice" as const,
  weekday: 2, // Tuesday
  starts_at: "10:00",
  ends_at: "11:20",
  week_parity: "all" as const,
};

function teacherName(): string {
  return DEMO_ACCOUNTS.find((a) => a.login === TEACHER_LOGIN)?.fullName ?? TEACHER_LOGIN;
}

export function lessonOut(): Record<string, unknown> {
  return {
    id: LESSON.id,
    term: { id: TERM.id, code: TERM.code },
    lesson_type: LESSON.lesson_type,
    group: { id: GROUP.id, code: GROUP.code },
    subject: { id: SUBJECT.id, code: SUBJECT.code, name: SUBJECT.name },
    teacher: { id: accountId(TEACHER_LOGIN), full_name: teacherName() },
    room: null,
    weekday: LESSON.weekday,
    starts_at: LESSON.starts_at,
    ends_at: LESSON.ends_at,
    week_parity: LESSON.week_parity,
  };
}

export function members(): { id: string; full_name: string; login: string }[] {
  return DEMO_ACCOUNTS.filter((a) => a.groupCode === GROUP.code).map((a) => ({
    id: accountId(a.login),
    full_name: a.fullName,
    login: a.login,
  }));
}

export interface GradeEvent {
  seq: number;
  occurred_at: string;
  actor_id: string;
  actor_name: string | null;
  actor_role: string;
  old_points: number | null;
  new_points: number;
  reason: string | null;
}

export interface GradeRow {
  id: string;
  student_id: string;
  group_id: string;
  term_id: string;
  subject_id: string;
  kind: "class";
  lesson_id: string;
  held_on: string;
  points: number;
  updated_at: string;
}

export interface GradeHistory {
  grade: GradeRow;
  events: GradeEvent[];
  intact: boolean;
}

const gradeRows = new Map<string, GradeRow>();
const gradeEvents = new Map<string, GradeEvent[]>();

function key(studentId: string, lessonId: string, heldOn: string): string {
  return `${studentId}|${lessonId}|${heldOn}`;
}

export function listGrades(filter: {
  group_id?: string | undefined;
  subject_id?: string | undefined;
  term_id?: string | undefined;
  student_id?: string | undefined;
}): GradeRow[] {
  return [...gradeRows.values()]
    .filter((row) => !filter.group_id || row.group_id === filter.group_id)
    .filter((row) => !filter.subject_id || row.subject_id === filter.subject_id)
    .filter((row) => !filter.term_id || row.term_id === filter.term_id)
    .filter((row) => !filter.student_id || row.student_id === filter.student_id);
}

export function gradeHistory(gradeId: string): GradeHistory | null {
  const row = [...gradeRows.values()].find((r) => r.id === gradeId);
  if (!row) return null;
  return { grade: row, events: gradeEvents.get(gradeId) ?? [], intact: true };
}

export interface SetGradeActor {
  id: string;
  fullName: string;
  role: string;
}

/** Mirrors `services/api/app/api/grades.py:_save` closely enough for a demo: insert or
 * update the row and always append an event, so every point has a history. */
export function setClassGrade(
  studentId: string,
  lessonId: string,
  heldOn: string,
  points: number,
  actor: SetGradeActor,
  reason: string | null,
): GradeRow {
  const id = key(studentId, lessonId, heldOn);
  const existing = gradeRows.get(id);
  if (existing && existing.points === points) return existing;
  const now = new Date().toISOString();
  const row: GradeRow = {
    id: existing?.id ?? uuidFor(`grade:${id}`),
    student_id: studentId,
    group_id: GROUP.id,
    term_id: TERM.id,
    subject_id: SUBJECT.id,
    kind: "class",
    lesson_id: lessonId,
    held_on: heldOn,
    points,
    updated_at: now,
  };
  gradeRows.set(id, row);
  const events = gradeEvents.get(row.id) ?? [];
  events.push({
    seq: events.length + 1,
    occurred_at: now,
    actor_id: actor.id,
    actor_name: actor.fullName,
    actor_role: actor.role,
    old_points: existing?.points ?? null,
    new_points: points,
    reason,
  });
  gradeEvents.set(row.id, events);
  return row;
}

function seed(): void {
  const dates = occurrencesOf(
    TERM.starts_on,
    TERM.ends_on,
    LESSON.weekday,
    LESSON.week_parity,
  ).filter((d) => d <= todayIso());
  const teacher: SetGradeActor = {
    id: accountId(TEACHER_LOGIN),
    fullName: teacherName(),
    role: "teacher",
  };
  const roster = members();
  const [first, second] = roster;
  const seedPoints: Record<string, number[]> = {};
  if (first) seedPoints[first.id] = [78, 92];
  if (second) seedPoints[second.id] = [65];
  for (const [studentId, pointsHistory] of Object.entries(seedPoints)) {
    const heldOn = dates[0];
    if (!heldOn) continue;
    for (const points of pointsHistory) {
      setClassGrade(
        studentId,
        LESSON.id,
        heldOn,
        points,
        teacher,
        points === pointsHistory[0] ? null : "уточнил балл после проверки",
      );
    }
  }
  if (second && dates[1]) {
    setClassGrade(second.id, LESSON.id, dates[1], 88, teacher, null);
  }
}

seed();
