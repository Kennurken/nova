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
  /** `null`: not known. */
  admission_year: number | null;
  /** From `admission_year`, as of today. `null`: not known, not started yet, or graduated. */
  course: number | null;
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
  /** Link to the building on a maps service (2GIS), for the "exact address" link on the campus map. */
  maps_url: string | null;
}

/** A new building to add (`map:edit`, the university admin); `maps_url`, if given, must be https. */
export interface BuildingIn {
  name: string;
  maps_url?: string | null;
}

export interface RoomOut {
  id: string;
  building_id: string;
  name: string;
  /** Seats; null when nobody measured the room (DF10 never suggests it). Missing in old demo data. */
  capacity?: number | null;
}

/** A new room to add (`map:edit`, the university admin). 409 if the name is taken in the building. */
export interface RoomIn {
  building_id: string;
  name: string;
  capacity?: number | null;
}

/**
 * A room taken by the timetable at some time of the week. Unlike `LessonOut` it covers the
 * whole university for every role, so it does not say whose class it is.
 */
export interface RoomSlotOut {
  room_id: string;
  lesson_type: LessonType;
  weekday: number;
  starts_at: string;
  ends_at: string;
  week_parity: "all" | "odd" | "even";
}

/**
 * What a shape on a floor plan stands for (U5/B6). `room` and `hall` are places with a
 * door plate and may point at a room of the directory; the rest is the floor around them.
 */
export type PlanShapeKind =
  "room" | "hall" | "corridor" | "stairs" | "elevator" | "wc" | "entrance" | "label";

/**
 * One axis-aligned rectangle of a floor plan. Coordinates and sizes are whole decimetres
 * from the plan's top-left corner, so 90 is 9 m; editors snap to 5 (half a metre).
 * Later shapes in `FloorPlanOut.shapes` are drawn on top of earlier ones.
 */
export interface PlanShape {
  /** Unique inside its plan; chosen by the client, kept by the server. */
  id: string;
  kind: PlanShapeKind;
  x: number;
  y: number;
  w: number;
  h: number;
  /** The directory room this place is (`room` and `hall` only), or `null` if not linked yet. */
  room_id: string | null;
  /** Free text drawn on the shape: a `label`'s words, or a name for a hall ("Актовый зал"). */
  label: string | null;
}

/** The plan of one floor of one building. */
export interface FloorPlanOut {
  building_id: string;
  floor: number;
  /** Size of the drawing area, decimetres. */
  width: number;
  height: number;
  shapes: PlanShape[];
  /** Grows by one on every save; a save must name the revision it started from. */
  revision: number;
  updated_at: string;
}

/**
 * A whole plan to store. `revision` is the one the editor loaded (0 for a new floor); a
 * stale revision is refused with 409, so two admins never overwrite each other silently.
 */
export interface FloorPlanIn {
  width: number;
  height: number;
  shapes: PlanShape[];
  revision: number;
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

/** Typed calls for `/structure/*` (everything but imports; writes: the curator and floor plans). */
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
    /** Add a building (`map:edit`, the university admin). 409 if the name is taken. */
    createBuilding: (body: BuildingIn) => client.post<BuildingOut>("/structure/buildings", body),
    /** Rename a building (`map:edit`). 409 if the name is taken. */
    renameBuilding: (buildingId: string, name: string) =>
      client.patch<BuildingOut>(`/structure/buildings/${buildingId}`, { name }),
    /** Set a building's link to its point on a public map (`map:edit`); `null` removes it.
     * 422 unless it starts with https://. */
    setBuildingMapsUrl: (buildingId: string, mapsUrl: string | null) =>
      client.patch<BuildingOut>(`/structure/buildings/${buildingId}`, { maps_url: mapsUrl }),
    /** Remove an empty building (`map:edit`). 409 if it still has rooms. */
    deleteBuilding: (buildingId: string) =>
      client.delete<undefined>(`/structure/buildings/${buildingId}`),
    listRooms: (params: { building_id?: string; limit?: number; offset?: number } = {}) =>
      client.get<RoomOut[]>("/structure/rooms", { query: query(params) }),
    /** Add a room to a building (`map:edit`). 409 if the name is taken in it. */
    createRoom: (body: RoomIn) => client.post<RoomOut>("/structure/rooms", body),
    /** Remove a room (`map:edit`). Its lessons keep their grades, just lose the room.
     * 409 if it has a booking (even a cancelled one): that table needs a room to point at. */
    deleteRoom: (roomId: string) => client.delete<undefined>(`/structure/rooms/${roomId}`),
    /** When rooms are taken in a term, by anyone's class. */
    listRoomOccupancy: (params: { term_id: string; building_id?: string }) =>
      client.get<RoomSlotOut[]>("/structure/rooms/occupancy", { query: query(params) }),
    /** Every stored floor plan of a building (B6); floors without one are simply absent. */
    listFloorPlans: (buildingId: string) =>
      client.get<FloorPlanOut[]>("/structure/floor-plans", {
        query: query({ building_id: buildingId }),
      }),
    /** Replace one floor's plan (`map:edit`, the university admin). 409 on a stale revision. */
    putFloorPlan: (buildingId: string, floor: number, plan: FloorPlanIn) =>
      client.put<FloorPlanOut>(`/structure/floor-plans/${buildingId}/${floor}`, plan),
  };
}

export type StructureApi = ReturnType<typeof createStructureApi>;
