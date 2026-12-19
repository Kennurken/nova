import type { ApiClient } from "./index.js";
import type { UnitRef } from "./students.js";

/** One student in the rating of their group (DF6). */
export interface RatingEntry {
  student_id: string;
  full_name: string | null;
  /** Null: fewer than `min_grades` grades in the term, or `hidden`. */
  place: number | null;
  /** One decimal; null together with `place`. */
  average: number | null;
  podium: boolean;
  /** The average is below `attention_below`. */
  attention: boolean;
  /** A classmate's result that the caller may not see. */
  hidden: boolean;
  /**
   * A JPEG data URL. The podium and the caller's own row always have it; other rows have
   * it while the answer's photo budget lasts, else null (show initials).
   */
  photo: string | null;
  /** Item id of the shop frame the student wears, e.g. `frame.gold`; null if none. */
  frame: string | null;
}

export interface GroupRatingOut {
  group_id: string;
  group_code: string;
  term_id: string;
  min_grades: number;
  attention_below: number;
  /** Best first, then students without a place; hidden ones last, by name. */
  entries: RatingEntry[];
}

/** The best student of a department in a term. Equal averages give several rows. */
export interface BestStudentOut {
  department: UnitRef;
  student_id: string;
  full_name: string | null;
  group_code: string;
  average: number;
  photo: string | null;
}

/** A student whose recent average fell (DF9). Same numbers as the student's own journal. */
export interface SignalEntry {
  student_id: string;
  full_name: string | null;
  /** Average of the class grades in the last `recent_days` up to the student's last one. */
  recent: number;
  /** Average of the class grades before that window. */
  before: number;
  drop: number;
}

export interface GroupSignalsOut {
  group_id: string;
  group_code: string;
  term_id: string;
  recent_days: number;
  /** Grades needed on each side of the window. */
  min_grades: number;
  drop_at_least: number;
  /** Biggest drop first. */
  entries: SignalEntry[];
}

/** Typed calls for `/ratings/*` (DF6, DF9). */
export function createRatingsApi(client: ApiClient) {
  return {
    group: (groupId: string, termId: string) =>
      client.get<GroupRatingOut>(`/ratings/groups/${groupId}`, { query: { term_id: termId } }),
    /** Teachers, the dean's office, the rectorate and the admin; 403 for the rest. */
    departments: (termId: string) =>
      client.get<BestStudentOut[]>("/ratings/departments", { query: { term_id: termId } }),
    /** Teachers of the group, its curator, the dean's office, the rectorate, the admin. */
    signals: (groupId: string, termId: string) =>
      client.get<GroupSignalsOut>(`/ratings/groups/${groupId}/signals`, {
        query: { term_id: termId },
      }),
  };
}

export type RatingsApi = ReturnType<typeof createRatingsApi>;
