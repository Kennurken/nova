import type { Role } from "@nova/types";
import type { ApiClient, QueryValue } from "./index.js";
import { watchLiveGrades, type LiveGradesOptions } from "./live.js";

/** The params interface above is a plain object of `QueryValue`s; TS just needs telling. */
function query(params: object): Record<string, QueryValue> {
  return params as Record<string, QueryValue>;
}

/** `CLASS` for a lesson occurrence, or a milestone (`services/api/app/grades/models.py`). */
export type GradeKind = "class" | "midterm1" | "midterm2" | "exam";

export interface GradeOut {
  id: string;
  student_id: string;
  group_id: string;
  term_id: string;
  subject_id: string;
  kind: GradeKind;
  /** `null` for a milestone grade. */
  lesson_id: string | null;
  /** `null` for a milestone grade. */
  held_on: string | null;
  points: number;
  updated_at: string;
}

export interface ListGradesParams {
  group_id?: string;
  subject_id?: string;
  term_id?: string;
  student_id?: string;
  limit?: number;
  offset?: number;
}

export interface SetClassGradeRequest {
  held_on: string;
  points: number;
  /** Required from a university admin correcting a grade that isn't theirs to teach. */
  reason?: string;
}

export type MilestoneKind = "midterm1" | "midterm2" | "exam";

export interface SetMilestoneGradeRequest {
  term_id: string;
  points: number;
  reason?: string;
}

export interface GradeEventOut {
  seq: number;
  occurred_at: string;
  actor_id: string;
  actor_name: string | null;
  actor_role: Role;
  old_points: number | null;
  new_points: number;
  reason: string | null;
  /** The `hash` of the university's previous event (64 hex); `null` unless the caller may verify the chain. */
  prev_hash?: string | null;
  /** This event's SHA-256 over its fields and `prev_hash`; `null` unless the caller may verify the chain. */
  hash?: string | null;
}

export interface GradeHistory {
  grade: GradeOut;
  events: GradeEventOut[];
  /** Every event hashes correctly and links to its stored predecessor. */
  intact: boolean;
}

export interface ChainOut {
  ok: boolean;
  events: number;
  first_broken_seq: number | null;
  unlogged_grades: number;
}

/**
 * DF11 "try to forge": the forger's level. `grade` changes only the grade; `event` also the
 * event's points; `event_rehash` also recomputes that event's hash; `rewrite_tail` recomputes
 * every later hash too.
 */
export type ChainAttack = "grade" | "event" | "event_rehash" | "rewrite_tail";

/** Which check caught the forgery: grade ≠ its latest event, a bad hash, a broken link, the tip. */
export type ChainCaughtBy = "grade_mismatch" | "hash" | "link" | "tip";

export interface ChainDrillRequest {
  /** The event to forge, from `history()` (verifiers see `seq` and hashes there). */
  seq: number;
  attack: ChainAttack;
  /** 0..100; omitted: 100, or 0 when the real points are already 100. */
  points?: number;
}

export interface ChainDrillOut {
  attack: ChainAttack;
  seq: number;
  grade_id: string;
  points_before: number;
  points_after: number;
  /** Events copied and checked: from `seq` to the tip of the chain. */
  checked_events: number;
  grade_matches_log: boolean;
  first_broken_seq: number | null;
  broken: {
    seq: number;
    /** `hash`: the event's hash does not match its fields; `prev_hash`: it does not link to its predecessor. */
    field: "hash" | "prev_hash";
    stored: string;
    expected: string;
  } | null;
  /** The forged copy's last hash against the real one: only `rewrite_tail` changes it. */
  tip: { seq: number; real_hash: string; forged_hash: string; matches: boolean };
  detected: boolean;
  caught_by: ChainCaughtBy | null;
}

/** DF11: 10+ corrections of grades already set, by one person, with pauses of ≤10 minutes. */
export interface GradeBurst {
  actor_id: string;
  actor_name: string | null;
  actor_role: Role;
  started_at: string;
  ended_at: string;
  changes: number;
  students: number;
  groups: number;
  raised: number;
  lowered: number;
  /** Mean of `new_points - old_points`, one decimal. */
  avg_delta: number;
  /** Event numbers of the burst, at most 50. */
  seqs: number[];
}

/** Typed calls for `/grades/*` — the hash-chained audit log lives entirely server-side. */
export function createGradesApi(client: ApiClient) {
  return {
    list: (params: ListGradesParams = {}) =>
      client.get<GradeOut[]>("/grades", { query: query(params) }),
    setClassGrade: (studentId: string, lessonId: string, body: SetClassGradeRequest) =>
      client.put<GradeOut>(`/grades/${studentId}/lessons/${lessonId}`, body),
    setMilestoneGrade: (
      studentId: string,
      subjectId: string,
      kind: MilestoneKind,
      body: SetMilestoneGradeRequest,
    ) => client.put<GradeOut>(`/grades/${studentId}/subjects/${subjectId}/${kind}`, body),
    history: (gradeId: string) => client.get<GradeHistory>(`/grades/${gradeId}/history`),
    verifyChain: () => client.get<ChainOut>("/grades/chain"),
    /** Forge a copy of the chain (never the real one) and see what catches it. Rectorate, admin. */
    chainDrill: (body: ChainDrillRequest) =>
      client.post<ChainDrillOut>("/grades/chain/drill", body),
    /** Mass corrections, latest first. `days` 1..365, 30 by default. Rectorate, admin. */
    anomalies: (days?: number) =>
      client.get<GradeBurst[]>("/grades/anomalies", { query: query({ days }) }),
    /** DF15: my new grades as they are saved, until `signal` aborts. Students only. */
    live: (onGrade: (grade: GradeOut) => void, options?: LiveGradesOptions) =>
      watchLiveGrades(client, onGrade, options),
  };
}

export type GradesApi = ReturnType<typeof createGradesApi>;
