/**
 * The whole demo university for demo mode (DEMO-U0, DEMO-P2): the same two terms,
 * staff, eight groups, subjects, 200 students and timetable that
 * `python -m app.cli seed-demo` puts in a real database. `university.json` is the output
 * of `python -m app.cli export-demo-fixture` (regenerate with `pnpm demo:fixture`); an
 * API test fails when the two drift apart.
 *
 * The ~28k grades are not in the JSON: `planGrades` computes them from the seed's rules
 * (`gradeRules.ts`), up to yesterday, and a test checks them against the fixture's
 * `grades_check`.
 *
 * Grades are mutable in memory and every change appends to a per-university event log
 * linked by SHA-256 like `grade_events` on the server, so the history and chain check
 * screens show a real chain. State resets on reload.
 */

import type { ContactsOut, ProjectOut } from "@nova/api-client";
import type { UniversityRole } from "@nova/types";
import { minutesOf } from "../lib/roomStatus";
import { addDaysIso, educationWeek, todayIso } from "../lib/weeks";
import {
  classDays,
  gradedInClass,
  hashParts,
  milestoneDay,
  milestonesDue,
  points,
  type GradeRuleSettings,
} from "./gradeRules";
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
  admission_year: number | null;
  course: number | null;
}

/** A department or a faculty. */
interface Unit {
  id: string;
  code: string;
  name: string;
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
  /** Seats; null when nobody measured the room (DF10 never suggests it). */
  capacity?: number | null;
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

/** A filled-in profile (DF5); a contact the student has not given is left out. */
export interface SeededProfile {
  student_id: string;
  about: string;
  contacts: Partial<ContactsOut>;
  projects: ProjectOut[];
}

interface Fixture {
  university: { slug: string; name: string };
  grades_until: string;
  terms: Term[];
  staff: Staff[];
  rooms: Room[];
  /** The university's pair grid (DF2), local times `HH:MM`. */
  pair_slots: { number: number; starts_at: string; ends_at: string }[];
  faculties: Unit[];
  departments: (Unit & { faculty_id: string })[];
  groups: (Group & { admission_year: number })[];
  subjects: Subject[];
  students: Student[];
  lessons: Lesson[];
  profiles: SeededProfile[];
  grade_rules: GradeRuleSettings;
  /** Per term id, up to `grades_until`: what `planGrades` must give (drift check). */
  grades_check: Record<string, { class: number; milestones: number; points: number }>;
}

const data = raw as unknown as Fixture;

export const UNIVERSITY = data.university;
export const TERMS: readonly Term[] = data.terms;
export const STAFF: readonly Staff[] = data.staff;
export const GROUPS: readonly Group[] = data.groups.map(
  ({ id, code, department_id, curator, admission_year }) => ({
    id,
    code,
    department_id,
    curator,
    admission_year,
    course: courseOn(admission_year, todayIso()),
  }),
);
export const PROFILES: readonly SeededProfile[] = data.profiles;
export const SUBJECTS: readonly Subject[] = data.subjects;
export const STUDENTS: readonly Student[] = data.students;
export const LESSONS: readonly Lesson[] = data.lessons;
export const PAIR_SLOTS: Fixture["pair_slots"] = data.pair_slots;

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

/** The course of a group on a date, as `app/structure/courses.py` counts it. */
export function courseOn(admissionYear: number, iso: string): number | null {
  const [year = 0, month = 0] = iso.split("-").map(Number);
  const course = (month >= 9 ? year : year - 1) - admissionYear + 1;
  return course >= 1 && course <= 7 ? course : null;
}

/** Where a group belongs, the answer of `GET /students/me`. */
export function studyPlace(groupId: string) {
  const group = data.groups.find((g) => g.id === groupId);
  const department = data.departments.find((d) => d.id === group?.department_id);
  const faculty = data.faculties.find((f) => f.id === department?.faculty_id);
  if (!group || !department || !faculty) return undefined;
  return {
    group_id: group.id,
    group_code: group.code,
    course: courseOn(group.admission_year, todayIso()),
    department: { code: department.code, name: department.name },
    faculty: { code: faculty.code, name: faculty.name },
    curator_name: group.curator?.full_name ?? null,
  };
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

/** 2GIS link for the "exact address" line on the campus map, by building name; unset buildings hide the link. */
const BUILDING_MAPS_URL: Readonly<Record<string, string>> = {};

export function buildings(): { id: string; name: string; maps_url: string | null }[] {
  const byId = new Map<string, string>();
  for (const room of rooms()) byId.set(room.building_id, room.building_name);
  return [...byId].map(([id, name]) => ({ id, name, maps_url: BUILDING_MAPS_URL[name] ?? null }));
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

/**
 * Events are logged at once and hashed in order behind them: seeding ~28k grades with
 * one SHA-256 await each kept the demo busy for most of a second, and only the history
 * and the chain check need the hashes. `hashed()` resolves once every event logged so
 * far has its `prev_hash` and `hash`; whoever reads them awaits it first.
 */
let hashedCount = 0;
let hashing: Promise<void> = Promise.resolve();

export function hashed(): Promise<void> {
  hashing = hashing.then(async () => {
    for (; hashedCount < log.length; hashedCount += 1) {
      const event = log[hashedCount];
      if (!event) break;
      event.prev_hash = log[hashedCount - 1]?.hash ?? GENESIS;
      event.hash = await sha256Hex(canonical(event));
    }
  });
  return hashing;
}

function record(
  row: GradeRow,
  oldPoints: number | null,
  actor: Actor,
  reason: string | null,
  at: string,
): void {
  log.push({
    seq: log.length + 1,
    grade_id: row.id,
    occurred_at: at,
    actor_id: actor.id,
    actor_name: actor.fullName,
    actor_role: actor.role,
    old_points: oldPoints,
    new_points: row.points,
    reason,
    prev_hash: "",
    hash: "",
  });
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
  const row = putGrade(input, actor, reason, at);
  await hashed();
  return row;
}

function putGrade(input: SaveInput, actor: Actor, reason: string | null, at: string): GradeRow {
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
  record(row, existing?.points ?? null, actor, reason, at);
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
  await hashed();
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
  await hashed();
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

export interface PlannedGrade {
  term: Term;
  student: Student;
  subject: { id: string; code: string };
  kind: GradeKind;
  lesson: Lesson | null;
  heldOn: string | null;
  points: number;
  /** When the grade reads as set: the class day, or the milestone's day. */
  on: string;
}

/**
 * Every grade the seed rules give up to `until` (`app/demo/fixture.py` `planned`), in
 * the order the log reads: by day, classes before milestones.
 */
export function planGrades(until: string): PlannedGrade[] {
  const rules = data.grade_rules;
  const byGroup = new Map<string, Student[]>();
  for (const s of STUDENTS) byGroup.set(s.group_id, [...(byGroup.get(s.group_id) ?? []), s]);
  const out: PlannedGrade[] = [];
  for (const term of TERMS) {
    const mine = LESSONS.filter((l) => l.term.id === term.id);
    for (const lesson of mine) {
      for (const day of classDays(rules, lesson, term.starts_on, term.ends_on, until)) {
        const key = [lesson.subject.code, lesson.lesson_type, day] as const;
        for (const student of byGroup.get(lesson.group.id) ?? []) {
          if (!gradedInClass(rules, student.login, ...key)) continue;
          out.push({
            term,
            student,
            subject: lesson.subject,
            kind: "class",
            lesson,
            heldOn: day,
            points: points(student.login, ...key),
            on: day,
          });
        }
      }
    }
    const taught = new Map<string, Lesson["subject"] & { groupId: string }>();
    for (const l of mine)
      taught.set(`${l.group.id}|${l.subject.code}`, { ...l.subject, groupId: l.group.id });
    for (const kind of milestonesDue(rules, term.starts_on, term.ends_on, until)) {
      const on = milestoneDay(rules, term.starts_on, term.ends_on, kind);
      for (const subject of taught.values()) {
        for (const student of byGroup.get(subject.groupId) ?? []) {
          out.push({
            term,
            student,
            subject,
            kind,
            lesson: null,
            heldOn: null,
            points: points(student.login, subject.code, kind),
            on: on < until ? on : until,
          });
        }
      }
    }
  }
  return out.sort((a, b) =>
    a.on === b.on ? Number(a.kind !== "class") - Number(b.kind !== "class") : a.on < b.on ? -1 : 1,
  );
}

/** What the fixture's `grades_check` holds, recomputed here. */
export function gradesCheck(until: string): Fixture["grades_check"] {
  const check: Fixture["grades_check"] = {};
  for (const t of TERMS) check[t.id] = { class: 0, milestones: 0, points: 0 };
  for (const g of planGrades(until)) {
    const c = check[g.term.id];
    if (!c) continue;
    if (g.kind === "class") c.class += 1;
    else c.milestones += 1;
    c.points += g.points;
  }
  return check;
}

export const GRADES_CHECK = data.grades_check;
export const GRADES_UNTIL = data.grades_until;

/**
 * The demo keeps going: grades run up to yesterday (never before `grades_until`), so
 * a demo opened in December shows this week's classes graded, like a live journal.
 */
export function demoGradesUntil(today: string = todayIso()): string {
  const yesterday = addDaysIso(today, -1);
  return yesterday > data.grades_until ? yesterday : data.grades_until;
}

/**
 * When the teacher put the grade in: some time after the class ends (the same evening for most
 * classes, a few minutes apart per student), so "latest changes" read like a real day of work
 * and not one batch at noon. Milestones go in at 15:00. Almaty time, stored as UTC.
 */
function gradedAt(g: PlannedGrade): string {
  if (g.kind !== "class" || !g.lesson) return new Date(`${g.on}T15:00:00+05:00`).toISOString();
  const delay = 10 + (hashParts("entered", g.lesson.id, g.on) % 300);
  const perStudent = hashParts("entered", g.lesson.id, g.on, g.student.login) % 4;
  const minutes = Math.min(minutesOf(g.lesson.ends_at) + delay + perStudent, 23 * 60 + 50);
  const hh = String(Math.floor(minutes / 60)).padStart(2, "0");
  const mm = String(minutes % 60).padStart(2, "0");
  return new Date(`${g.on}T${hh}:${mm}:00+05:00`).toISOString();
}

function seed(): void {
  for (const g of planGrades(demoGradesUntil())) {
    const teacher = g.lesson?.teacher ?? subjectTeacher(g.student.group_id, g.subject.id);
    if (!teacher) continue;
    putGrade(
      {
        studentId: g.student.id,
        subjectId: g.subject.id,
        termId: g.term.id,
        kind: g.kind,
        lessonId: g.lesson?.id ?? null,
        heldOn: g.heldOn,
        points: g.points,
      },
      { id: teacher.id, fullName: teacher.full_name, role: "teacher" },
      // Like `seed-demo` in the API: it is the event's user agent there, never a reason.
      null,
      gradedAt(g),
    );
  }
}

/**
 * Resolves once the seeded grades are in place. Their chain hashes follow in the
 * background (`hashed()`).
 */
export const ready: Promise<void> = Promise.resolve().then(() => {
  seed();
  void hashed();
});
