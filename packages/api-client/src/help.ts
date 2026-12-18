import type { ApiClient } from "./index.js";

/** A mark's life: `pending` until the helped student confirms or declines it; staff revoke. */
export type HelpStatus = "pending" | "confirmed" | "declined" | "revoked";

export interface HelpPerson {
  id: string;
  full_name: string | null;
}

/** One mark "I helped this classmate in this subject" (DF12). */
export interface HelpOut {
  id: string;
  helper: HelpPerson;
  helped: HelpPerson;
  subject_id: string;
  subject_name: string;
  note: string;
  status: HelpStatus;
  created_at: string;
  /** The last change of status; null while pending. */
  decided_at: string | null;
  /** Shop points of the helper: 5 once confirmed, otherwise 0. */
  points: number;
}

/** Marks I gave and received in the current term, newest first. */
export interface HelpMineOut {
  given: HelpOut[];
  received: HelpOut[];
}

export interface HelpSuggestedHelper {
  student_id: string;
  full_name: string | null;
}

/** A subject where I am behind, with up to three strong classmates, the best first. */
export interface HelpSuggestion {
  subject_id: string;
  subject_name: string;
  my_average: number;
  helpers: HelpSuggestedHelper[];
}

export interface HelpClaimIn {
  helped_id: string;
  subject_id: string;
  /** Up to 200 characters. */
  note?: string;
}

/**
 * Error codes of `/help/*`: `self_help`, `not_same_group`, `helper_too_weak` (422 on claim);
 * `pair_cooldown`, `weekly_limit` (409 on claim);
 * `not_pending` (409 on confirm, decline, withdraw); `helped_not_behind` (409 on confirm:
 * my own average is not below 60, so I can only decline); `not_revocable` (409 on revoke).
 */
export type HelpErrorCode =
  | "self_help"
  | "not_same_group"
  | "helper_too_weak"
  | "helped_not_behind"
  | "pair_cooldown"
  | "weekly_limit"
  | "not_pending"
  | "not_revocable";

/** Typed calls for `/help/*` (DF12). Students for their own marks; staff for a group's. */
export function createHelpApi(client: ApiClient) {
  return {
    /** Subjects where I am behind, with classmates who could help. */
    suggestions: () => client.get<HelpSuggestion[]>("/help/suggestions"),
    /** Marks that I helped a classmate; answers 201 with a pending mark. */
    claim: (body: HelpClaimIn) => client.post<HelpOut>("/help", body),
    /** Marks I gave and received in the current term. */
    mine: () => client.get<HelpMineOut>("/help/mine"),
    /** The helped student confirms a pending mark: the helper gets the points. */
    confirm: (id: string) => client.post<HelpOut>(`/help/${id}/confirm`),
    /** The helped student declines a pending mark. */
    decline: (id: string) => client.post<HelpOut>(`/help/${id}/decline`),
    /** The helper withdraws their own pending mark; answers 204. */
    withdraw: (id: string) => client.delete<undefined>(`/help/${id}`),
    /** A group's marks in the current term, for the staff who see the group. */
    group: (groupId: string) => client.get<HelpOut[]>(`/help/groups/${groupId}`),
    /** The curator, a teacher of the subject in the group or the admin takes a mark back. */
    revoke: (id: string) => client.post<HelpOut>(`/help/${id}/revoke`),
  };
}

export type HelpApi = ReturnType<typeof createHelpApi>;
