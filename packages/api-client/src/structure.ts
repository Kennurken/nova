import type { ApiClient, QueryValue } from "./index.js";

/** The params interfaces below are plain objects of `QueryValue`s; TS just needs telling. */
function query(params: object): Record<string, QueryValue> {
  return params as Record<string, QueryValue>;
}

export interface PersonRef {
  id: string;
  full_name: string | null;
}

export interface GroupOut {
  id: string;
  code: string;
  department_id: string;
  curator: PersonRef | null;
}

export interface MemberOut {
  id: string;
  full_name: string | null;
  /** `null` for a caller without the right to see logins (`sees_roster_logins`). */
  login: string | null;
}

export interface SubjectOut {
  id: string;
  code: string;
  name: string;
  department_id: string;
}

export interface WeekOut {
  number: number;
  parity: "odd" | "even";
}

export interface TermOut {
  id: string;
  code: string;
  name: string;
  starts_on: string;
  ends_on: string;
  weeks: number;
  /** The education week of the `on` date asked for; `null` if none was asked or it falls outside the term. */
  week: WeekOut | null;
}

export type LessonType = "lecture" | "practice" | "lab";

export interface GroupRef {
  id: string;
  code: string;
}

export interface SubjectRef {
  id: string;
  code: string;
  name: string;
}

export interface RoomRef {
  id: string;
  name: string;
  building_id: string;
  building_name: string;
}

export interface TermRef {
  id: string;
  code: string;
}

export interface LessonOut {
  id: string;
  term: TermRef;
  lesson_type: LessonType;
  group: GroupRef;
  subject: SubjectRef;
  teacher: PersonRef;
  room: RoomRef | null;
  /** ISO weekday: 1 (Monday) to 7 (Sunday). */
  weekday: number;
  /** `HH:MM`. */
  starts_at: string;
  ends_at: string;
  week_parity: "all" | "odd" | "even";
}

export interface BuildingOut {
  id: string;
  name: string;
}

export interface RoomOut {
  id: string;
  building_id: string;
  name: string;
}

export interface ListGroupsParams {
  department_id?: string;
  limit?: number;
  offset?: number;
}

export interface ListSubjectsParams {
  department_id?: string;
  limit?: number;
  offset?: number;
}

export interface ListTermsParams {
  /** Local date (`YYYY-MM-DD`): the response's `week` is this date's education week. */
  on?: string;
  limit?: number;
  offset?: number;
}

export interface ListLessonsParams {
  term_id?: string;
  lesson_type?: LessonType;
  group_id?: string;
  teacher_id?: string;
  subject_id?: string;
  weekday?: number;
  limit?: number;
  offset?: number;
}

/** Typed calls for `/structure/*` (everything but imports and writes other than the curator). */
export function createStructureApi(client: ApiClient) {
  return {
    listGroups: (params: ListGroupsParams = {}) =>
      client.get<GroupOut[]>("/structure/groups", { query: query(params) }),
    getGroup: (groupId: string) => client.get<GroupOut>(`/structure/groups/${groupId}`),
    listMembers: (groupId: string, params: { limit?: number; offset?: number } = {}) =>
      client.get<MemberOut[]>(`/structure/groups/${groupId}/members`, { query: query(params) }),
    listSubjects: (params: ListSubjectsParams = {}) =>
      client.get<SubjectOut[]>("/structure/subjects", { query: query(params) }),
    getSubject: (subjectId: string) => client.get<SubjectOut>(`/structure/subjects/${subjectId}`),
    listTerms: ({ on, ...rest }: ListTermsParams = {}) =>
      client.get<TermOut[]>("/structure/terms", { query: query({ date: on, ...rest }) }),
    getTerm: (termId: string, on?: string) =>
      client.get<TermOut>(`/structure/terms/${termId}`, { query: query({ date: on }) }),
    listLessons: (params: ListLessonsParams = {}) =>
      client.get<LessonOut[]>("/structure/lessons", { query: query(params) }),
    getLesson: (lessonId: string) => client.get<LessonOut>(`/structure/lessons/${lessonId}`),
    listBuildings: (params: { limit?: number; offset?: number } = {}) =>
      client.get<BuildingOut[]>("/structure/buildings", { query: query(params) }),
    listRooms: (params: { building_id?: string; limit?: number; offset?: number } = {}) =>
      client.get<RoomOut[]>("/structure/rooms", { query: query(params) }),
  };
}

export type StructureApi = ReturnType<typeof createStructureApi>;
