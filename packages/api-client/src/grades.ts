import type { Role } from "@nova/types";
import type { ApiClient, QueryValue } from "./index.js";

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
  };
}

export type GradesApi = ReturnType<typeof createGradesApi>;
