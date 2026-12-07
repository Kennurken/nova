/**
 * The whole demo university for demo mode (DEMO-U0 + DEMO-B1): the same terms, staff,
 * groups, subjects, 60 students, 45 timetable lessons and ~4.7k grades that
 * `python -m app.cli seed-demo` puts in a real database. `university.json` is the output
 * of `python -m app.cli export-demo-fixture` (regenerate with `pnpm demo:fixture`); an
 * API test fails when the two drift apart.
 *
 * Grades are mutable in memory and every change appends to a per-university event log
 * linked by SHA-256 like `grade_events` on the server, so the history and chain check
 * screens show a real chain. State resets on reload.
 */

import type { UniversityRole } from "@nova/types";
import { educationWeek } from "../lib/weeks";
import { uuidFor } from "./ids";
import raw from "./university.json";

export interface PersonRef {
  id: string;
  full_name: string;
}

export interface Staff extends PersonRef {
  login: string;
  role: UniversityRole;
}

export interface Student extends PersonRef {
  login: string;
  group_id: string;
}

export interface Group {
  id: string;
  code: string;
  department_id: string;
  curator: PersonRef | null;
}

export interface Subject {
  id: string;
  code: string;
  name: string;
  department_id: string;
}

export interface Term {
  id: string;
  code: string;
  name: string;
  starts_on: string;
  ends_on: string;
}

export interface Room {
  id: string;
  name: string;
  building_id: string;
  building_name: string;
}

export interface Lesson {
  id: string;
  term: { id: string; code: string };
  lesson_type: "lecture" | "practice" | "lab";
  group: { id: string; code: string };
  subject: { id: string; code: string; name: string };
  teacher: PersonRef;
  room: Room | null;
  weekday: number;
  starts_at: string;
  ends_at: string;
  week_parity: "all" | "odd" | "even";
}

export type GradeKind = "class" | "midterm1" | "midterm2" | "exam";
export type MilestoneKind = Exclude<GradeKind, "class">;

interface Fixture {
  university: { slug: string; name: string };
  grades_until: string;
  terms: Term[];
  staff: Staff[];
  rooms: Room[];
  groups: Group[];
  subjects: Subject[];
  students: Student[];
  lessons: Lesson[];
  /** `[student index, lesson index, held_on, points]`. */
  class_grades: [number, number, string, number][];
  /** `[student index, subject index, kind, points]`; the group is the student's. */
  milestone_grades: [number, number, MilestoneKind, number][];
}

const data = raw as unknown as Fixture;

export const UNIVERSITY = data.university;
export const TERMS: readonly Term[] = data.terms;
export const STAFF: readonly Staff[] = data.staff;
export const GROUPS: readonly Group[] = data.groups;
export const SUBJECTS: readonly Subject[] = data.subjects;
export const STUDENTS: readonly Student[] = data.students;
export const LESSONS: readonly Lesson[] = data.lessons;

const personByLogin = new Map<string, PersonRef>(
  [...STAFF, ...STUDENTS].map((p) => [p.login, { id: p.id, full_name: p.full_name }]),
);

/** The id `/auth/me` and every fixture row use for a person, from their login. */
export function personId(login: string): string {
  return personByLogin.get(login)?.id ?? uuidFor(`account:${login}`);
}

export function groupById(id: string): Group | undefined {
  return GROUPS.find((g) => g.id === id);
}

export function groupByCode(code: string): Group | undefined {
  return GROUPS.find((g) => g.code === code);
}

export function studentById(id: string): Student | undefined {
  return STUDENTS.find((s) => s.id === id);
}

export function termWithWeek(term: Term, on: string | null) {
  const weeks = educationWeek(term.starts_on, term.ends_on, term.ends_on)?.number ?? 1;
  const week = on ? educationWeek(term.starts_on, term.ends_on, on) : null;
  return { ...term, weeks, week: week ? { number: week.number, parity: week.parity } : null };
}

/** Every room of the campus, with or without classes in it. */
export function rooms(): Room[] {
  return [...data.rooms];
}

export function buildings(): { id: string; name: string }[] {
  const byId = new Map<string, string>();
  for (const room of rooms()) byId.set(room.building_id, room.building_name);
  return [...byId].map(([id, name]) => ({ id, name }));
}

// --- grades and their hash-chained log -----------------------------------------------

export interface GradeRow {
  id: string;
  student_id: string;
  group_id: string;
  term_id: string;
  subject_id: string;
  kind: GradeKind;
  lesson_id: string | null;
  held_on: string | null;
  points: number;
  updated_at: string;
}

export interface GradeEvent {
  seq: number;
  grade_id: string;
  occurred_at: string;
  actor_id: string;
  actor_name: string | null;
  actor_role: string;
  old_points: number | null;
  new_points: number;
  reason: string | null;
  prev_hash: string;
  hash: string;
}

export interface Actor {
  id: string;
  fullName: string;
  role: string;
}

const GENESIS = "0".repeat(64);
const rows = new Map<string, GradeRow>(); // natural key -> row
const rowsById = new Map<string, GradeRow>();
const log: GradeEvent[] = [];

function naturalKey(
  studentId: string,
  subjectId: string,
  kind: GradeKind,
  lessonId: string | null,
  heldOn: string | null,
): string {
  return [studentId, subjectId, kind, lessonId ?? "", heldOn ?? ""].join("|");
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** What the hash covers: every field of the event and the hash before it. */
function canonical(event: Omit<GradeEvent, "hash">): string {
  return JSON.stringify([
    event.seq,
    event.grade_id,
    event.occurred_at,
    event.actor_id,
    event.actor_role,
    event.old_points,
    event.new_points,
    event.reason,
    event.prev_hash,
  ]);
}

async function append(
  row: GradeRow,
  oldPoints: number | null,
  actor: Actor,
  reason: string | null,
  at: string,
): Promise<void> {
  const prev = log.at(-1);
  const event: Omit<GradeEvent, "hash"> = {
    seq: log.length + 1,
    grade_id: row.id,
    occurred_at: at,
    actor_id: actor.id,
    actor_name: actor.fullName,
    actor_role: actor.role,
    old_points: oldPoints,
    new_points: row.points,
    reason,
    prev_hash: prev?.hash ?? GENESIS,
  };
  log.push({ ...event, hash: await sha256Hex(canonical(event)) });
}

interface SaveInput {
  studentId: string;
  subjectId: string;
  termId: string;
  kind: GradeKind;
  lessonId: string | null;
  heldOn: string | null;
  points: number;
}

/** Insert or update a grade and append its event in one step — never one without the other. */
export async function saveGrade(
  input: SaveInput,
  actor: Actor,
  reason: string | null,
  at: string = new Date().toISOString(),
): Promise<GradeRow> {
  const student = studentById(input.studentId);
  if (!student) throw new Error("unknown student");
  const key = naturalKey(
    input.studentId,
    input.subjectId,
    input.kind,
    input.lessonId,
    input.heldOn,
  );
  const existing = rows.get(key);
  if (existing && existing.points === input.points) return existing;
  const row: GradeRow = {
    id: existing?.id ?? uuidFor(`grade:${key}`),
    student_id: input.studentId,
    group_id: student.group_id,
    term_id: input.termId,
    subject_id: input.subjectId,
    kind: input.kind,
    lesson_id: input.lessonId,
    held_on: input.heldOn,
    points: input.points,
    updated_at: at,
  };
  rows.set(key, row);
  rowsById.set(row.id, row);
  await append(row, existing?.points ?? null, actor, reason, at);
  return row;
}

export function listGrades(filter: {
  group_id?: string | null;
  subject_id?: string | null;
  term_id?: string | null;
  student_id?: string | null;
}): GradeRow[] {
  const out: GradeRow[] = [];
  for (const row of rows.values()) {
    if (filter.group_id && row.group_id !== filter.group_id) continue;
    if (filter.subject_id && row.subject_id !== filter.subject_id) continue;
    if (filter.term_id && row.term_id !== filter.term_id) continue;
    if (filter.student_id && row.student_id !== filter.student_id) continue;
    out.push(row);
  }
  return out;
}

export function gradeById(id: string): GradeRow | undefined {
  return rowsById.get(id);
}

export function eventsOf(gradeId: string): GradeEvent[] {
  return log.filter((e) => e.grade_id === gradeId);
}

/** Recompute every hash and link, like `GET /grades/chain`. */
export async function verifyChain(): Promise<{
  ok: boolean;
  events: number;
  first_broken_seq: number | null;
}> {
  let prev = GENESIS;
  for (const event of log) {
    const { hash, ...rest } = event;
    if (event.prev_hash !== prev || (await sha256Hex(canonical(rest))) !== hash) {
      return { ok: false, events: log.length, first_broken_seq: event.seq };
    }
    prev = hash;
  }
  return { ok: true, events: log.length, first_broken_seq: null };
}

export async function chainIntact(gradeId: string): Promise<boolean> {
  const mine = new Set(eventsOf(gradeId).map((e) => e.seq));
  let prev = GENESIS;
  for (const event of log) {
    if (mine.has(event.seq)) {
      const { hash, ...rest } = event;
      if (event.prev_hash !== prev || (await sha256Hex(canonical(rest))) !== hash) return false;
    }
    prev = event.hash;
  }
  return true;
}

/** The lecture teacher of a subject for a group, who `seed-demo` books milestone grades under. */
function subjectTeacher(groupId: string, subjectId: string): PersonRef | undefined {
  const lessons = LESSONS.filter((l) => l.group.id === groupId && l.subject.id === subjectId);
  return (lessons.find((l) => l.lesson_type === "lecture") ?? lessons[0])?.teacher;
}

function at<T>(array: readonly T[], index: number): T {
  const value = array[index];
  if (value === undefined) throw new Error(`fixture index ${index} out of range`);
  return value;
}

async function seed(): Promise<void> {
  const term = at(TERMS, 0);
  for (const [s, l, heldOn, points] of data.class_grades) {
    const student = at(STUDENTS, s);
    const lesson = at(LESSONS, l);
    await saveGrade(
      {
        studentId: student.id,
        subjectId: lesson.subject.id,
        termId: lesson.term.id,
        kind: "class",
        lessonId: lesson.id,
        heldOn,
        points,
      },
      { id: lesson.teacher.id, fullName: lesson.teacher.full_name, role: "teacher" },
      "seed-demo",
      `${heldOn}T12:00:00Z`,
    );
  }
  for (const [s, j, kind, points] of data.milestone_grades) {
    const student = at(STUDENTS, s);
    const subject = at(SUBJECTS, j);
    const teacher = subjectTeacher(student.group_id, subject.id);
    if (!teacher) continue;
    await saveGrade(
      {
        studentId: student.id,
        subjectId: subject.id,
        termId: term.id,
        kind,
        lessonId: null,
        heldOn: null,
        points,
      },
      { id: teacher.id, fullName: teacher.full_name, role: "teacher" },
      "seed-demo",
      `${data.grades_until}T15:00:00Z`,
    );
  }
}

/** Resolves once the seeded grades and their chain are in place. */
export const ready: Promise<void> = seed();
