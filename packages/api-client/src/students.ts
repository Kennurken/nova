import type { ApiClient, QueryValue } from "./index.js";

export interface StudentOut {
  id: string;
  full_name: string | null;
  login: string;
  group_id: string;
  group_code: string;
}

export interface StudentCard extends StudentOut {
  curator_id: string | null;
  curator_name: string | null;
}

/** A department or a faculty. */
export interface UnitRef {
  code: string;
  name: string;
}

/** Where the signed-in student studies (DF4). */
export interface StudyPlaceOut {
  group_id: string;
  group_code: string;
  /** Null until the university fills the group's year of admission. */
  course: number | null;
  department: UnitRef;
  faculty: UnitRef;
  curator_name: string | null;
}

export interface SearchStudentsParams {
  q?: string;
  group_id?: string;
  limit?: number;
  offset?: number;
}

/** The params interface above is a plain object of `QueryValue`s; TS just needs telling. */
function query(params: object): Record<string, QueryValue> {
  return params as Record<string, QueryValue>;
}

/** Typed calls for `/students/*` (DEMO-B4): search and the card, scoped server-side to who may see logins. */
export function createStudentsApi(client: ApiClient) {
  return {
    search: (params: SearchStudentsParams = {}) =>
      client.get<StudentOut[]>("/students", { query: query(params) }),
    /** Students only; `no_group` (404) until the student is put into a group. */
    me: () => client.get<StudyPlaceOut>("/students/me"),
    get: (studentId: string) => client.get<StudentCard>(`/students/${studentId}`),
  };
}

export type StudentsApi = ReturnType<typeof createStudentsApi>;
