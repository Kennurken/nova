/**
 * Demo-mode backend: a `fetch`-compatible function that answers `/auth/*` the same way
 * `services/api/app/auth/service.py` does, over the fixed roster in `accounts.ts`
 * instead of a database. Wired in by `authStore.ts` only when `VITE_DEMO=1`, so the web
 * build can run on static hosting with no API behind it (DEMO-U0).
 *
 * State lives in module-level maps and is lost on reload — a demo session is short and
 * that is the expected reset. Not a security boundary: passwords and tokens are plain
 * strings held in memory, same spirit as everything else here being fictional data.
 */

import type { FloorPlanIn, ItemKind, RoomSlotOut } from "@nova/api-client";
import { isAtLeast, type UniversityRole } from "@nova/types";
import {
  DEMO_ACCOUNTS,
  DEMO_PASSWORD,
  DEMO_UNIVERSITY,
  secretFor,
  type DemoAccount,
} from "./accounts";
import { BookingError, canBook as canBookRole, createBookings } from "./bookings";
import { FloorPlanError, createFloorPlanStore } from "./floorPlans";
import { SCALE as FORECAST_SCALE, subjectForecasts } from "./forecast";
import { uuidFor } from "./ids";
import { createProfileStore } from "./profiles";
import { localeOf, localizeBody, personName } from "./localize";
import { LOW_AVERAGE, MIN_GRADES, asClassmate, departmentBest, groupRating } from "./rating";
import { createShopStore, earnedFor, seededFrame, seededTheme, ShopError } from "./shop";
import { DROP_POINTS, ENOUGH, RECENT_DAYS, groupSignals } from "./signals";
import {
  GROUPS,
  LESSONS,
  PAIR_SLOTS,
  PROFILES,
  STAFF,
  STUDENTS,
  SUBJECTS,
  TERMS,
  UNIVERSITY,
  buildings,
  chainIntact,
  eventsOf,
  hashed,
  gradeById,
  groupById,
  groupByCode,
  listGrades,
  personId,
  ready,
  rooms,
  saveGrade,
  studentById,
  studyPlace,
  termWithWeek,
  verifyChain,
  type Group,
  type Lesson,
  type MilestoneKind,
  type Room,
} from "./university";
import { verifyCode } from "./totp";

type ChallengePurpose = "password_change" | "totp_enrollment" | "totp";
type SignInStatus =
  "ok" | "password_change_required" | "totp_enrollment_required" | "totp_required";

const STATUS_FOR: Record<ChallengePurpose, SignInStatus> = {
  password_change: "password_change_required",
  totp_enrollment: "totp_enrollment_required",
  totp: "totp_required",
};

interface AccountState {
  readonly login: string;
  readonly fullName: string;
  readonly role: UniversityRole;
  readonly groupCode: string | null;
  mustChangePassword: boolean;
  totpSecret: string | null;
  totpEnabled: boolean;
  pendingTotpSecret: string | null;
  recoveryCodes: string[];
}

interface Challenge {
  login: string;
  purpose: ChallengePurpose;
}

const UNIVERSITY_ID = uuidFor("university:demo");

/** The featured roster from `accounts.ts`, then everyone else in the demo university. */
function rosterWithEveryone(): DemoAccount[] {
  const featured = new Set(DEMO_ACCOUNTS.map((a) => a.login));
  const groupCode = (id: string) => groupById(id)?.code ?? null;
  return [
    ...DEMO_ACCOUNTS,
    ...STAFF.filter((p) => !featured.has(p.login)).map((p) => ({
      login: p.login,
      fullName: p.full_name,
      role: p.role,
      groupCode: null,
      totpSecret: isAtLeast(p.role, "teacher") ? secretFor(p.login) : null,
      mustChangePassword: false,
    })),
    ...STUDENTS.filter((p) => !featured.has(p.login)).map((p) => ({
      login: p.login,
      fullName: p.full_name,
      role: "student" as const,
      groupCode: groupCode(p.group_id),
      totpSecret: null,
      mustChangePassword: false,
    })),
  ];
}

const accounts = new Map<string, AccountState>(
  rosterWithEveryone().map((a: DemoAccount) => [
    a.login,
    {
      login: a.login,
      fullName: a.fullName,
      role: a.role,
      groupCode: a.groupCode,
      mustChangePassword: a.mustChangePassword,
      totpSecret: a.totpSecret,
      totpEnabled: a.totpSecret !== null,
      pendingTotpSecret: null,
      recoveryCodes: [],
    },
  ]),
);

let pilotRequests = 0;
const challenges = new Map<string, Challenge>();
const sessions = new Map<string, string>(); // access token -> login
const refreshTokens = new Map<string, string>(); // refresh token -> login

function randomToken(): string {
  return crypto.randomUUID();
}

const RECOVERY_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

function newRecoveryCodes(): string[] {
  const codes: string[] = [];
  for (let i = 0; i < 10; i++) {
    const raw = Array.from(crypto.getRandomValues(new Uint8Array(10)))
      .map((b) => RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length])
      .join("");
    codes.push(`${raw.slice(0, 5)}-${raw.slice(5)}`);
  }
  return codes;
}

/** Rooms added through the editor this session: typed in while drawing, not in the fixture. */
const extraRooms: Room[] = [];
/** Rooms removed through the editor this session; `rooms()` always has the seeded ones. */
const deletedRooms = new Set<string>();

function allRooms(): Room[] {
  return [...rooms(), ...extraRooms].filter((r) => !deletedRooms.has(r.id));
}

const floorPlans = createFloorPlanStore(() => allRooms());
/** Buildings added through the editor this session; `buildings()` only knows ones with rooms. */
const extraBuildings: { id: string; name: string; maps_url: string | null }[] = [];
/** Map links this session gave a building of `buildings()` (ones in `extraBuildings` keep their own). */
const linkedBuildings = new Map<string, string | null>();
/** Renames this session gave a building `buildings()` or `extraBuildings` already had. */
const renamedBuildings = new Map<string, string>();

function allBuildings(): { id: string; name: string; maps_url: string | null }[] {
  return [
    ...buildings().map((b) => ({
      ...b,
      name: renamedBuildings.get(b.id) ?? b.name,
      maps_url: linkedBuildings.has(b.id) ? (linkedBuildings.get(b.id) ?? null) : b.maps_url,
    })),
    ...extraBuildings,
  ];
}

class MockError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const bookings = createBookings({
  slots: PAIR_SLOTS,
  rooms: rooms(),
  lessons: LESSONS,
  terms: TERMS,
});

/** Runs a booking call as `actor`, turning the module's errors into API errors. */
function asBooker<T>(
  actor: AccountState,
  run: (me: { id: string; role: UniversityRole; fullName: string }) => T,
): T {
  try {
    return run({ id: personId(actor.login), role: actor.role, fullName: actor.fullName });
  } catch (error) {
    if (error instanceof BookingError) throw new MockError(error.status, error.code, error.message);
    throw error;
  }
}

function dateParam(url: URL): string {
  const date = url.searchParams.get("date") ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new MockError(422, "validation_error", "date must be YYYY-MM-DD");
  }
  return date;
}

function requiresTotp(role: UniversityRole): boolean {
  return isAtLeast(role, "teacher");
}

interface TokenPair {
  access_token: string;
  refresh_token: string;
  token_type: "bearer";
  expires_in: number;
}

interface Outcome {
  status: SignInStatus;
  challenge_token: string | null;
  tokens: TokenPair | null;
  recovery_codes: string[] | null;
}

function openSession(account: AccountState): TokenPair {
  const access = randomToken();
  const refresh = randomToken();
  sessions.set(access, account.login);
  refreshTokens.set(refresh, account.login);
  return { access_token: access, refresh_token: refresh, token_type: "bearer", expires_in: 900 };
}

function challenge(login: string, purpose: ChallengePurpose): Outcome {
  const token = randomToken();
  challenges.set(token, { login, purpose });
  return {
    status: STATUS_FOR[purpose],
    challenge_token: token,
    tokens: null,
    recovery_codes: null,
  };
}

/** Mirrors `service._next_step`: forced change, then TOTP enrolment or code, then a session. */
function nextStep(account: AccountState, method: "password" | "totp" | "recovery_code"): Outcome {
  if (account.mustChangePassword) return challenge(account.login, "password_change");
  if (!account.totpEnabled && requiresTotp(account.role)) {
    return challenge(account.login, "totp_enrollment");
  }
  if (account.totpEnabled && method === "password") return challenge(account.login, "totp");
  return {
    status: "ok",
    challenge_token: null,
    tokens: openSession(account),
    recovery_codes: null,
  };
}

function requireChallenge(
  token: string,
  purpose: ChallengePurpose,
): { login: string; account: AccountState } {
  const found = challenges.get(token);
  if (!found || found.purpose !== purpose)
    throw new MockError(401, "invalid_token", "Invalid or expired token");
  const account = accounts.get(found.login);
  if (!account) throw new MockError(401, "invalid_token", "Invalid or expired token");
  return { login: found.login, account };
}

function passwordProblem(password: string, login: string): string | null {
  if (password.length < 12) return "password_too_short";
  if (password.length > 128) return "password_too_long";
  if (password.trim().toLowerCase() === login.trim().toLowerCase()) return "password_matches_login";
  if (password === DEMO_PASSWORD) return "password_reused";
  return null;
}

type Handler = (
  body: Record<string, unknown>,
  headers: Headers,
  url: URL,
) => Promise<unknown> | unknown;

function bearerLogin(headers: Headers): AccountState {
  const auth = headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const login = sessions.get(token);
  const account = login ? accounts.get(login) : undefined;
  if (!account) throw new MockError(401, "session_expired", "Session expired, sign in again");
  return account;
}

const ROUTES: Record<string, Handler> = {
  "POST /auth/login": (body) => {
    const login = String(body["login"] ?? "")
      .trim()
      .toLowerCase();
    const university = String(body["university"] ?? "");
    const password = String(body["password"] ?? "");
    const account = accounts.get(login);
    if (university !== DEMO_UNIVERSITY || !account || password !== DEMO_PASSWORD) {
      throw new MockError(401, "invalid_credentials", "Invalid login or password");
    }
    return nextStep(account, "password");
  },

  "POST /auth/password/initial": (body) => {
    const { account } = requireChallenge(String(body["challenge_token"]), "password_change");
    const newPassword = String(body["new_password"] ?? "");
    const problem = passwordProblem(newPassword, account.login);
    if (problem) throw new MockError(422, problem, "Password does not meet the policy");
    account.mustChangePassword = false;
    challenges.delete(String(body["challenge_token"]));
    return nextStep(account, "password");
  },

  "POST /auth/totp/enroll": (body) => {
    const { account } = requireChallenge(String(body["challenge_token"]), "totp_enrollment");
    if (account.totpEnabled) throw new MockError(409, "totp_already_enabled", "Already enabled");
    const secret = Array.from(crypto.getRandomValues(new Uint8Array(20)))
      .map((b) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[b % 32])
      .join("");
    account.pendingTotpSecret = secret;
    const otpauthUri = `otpauth://totp/Nova:${encodeURIComponent(account.login)}?secret=${secret}&issuer=Nova`;
    return { secret, otpauth_uri: otpauthUri };
  },

  "POST /auth/totp/enroll/confirm": async (body) => {
    const token = String(body["challenge_token"]);
    const { account } = requireChallenge(token, "totp_enrollment");
    if (!account.pendingTotpSecret)
      throw new MockError(401, "invalid_token", "Invalid or expired token");
    const ok = await verifyCode(account.pendingTotpSecret, String(body["code"] ?? ""));
    if (!ok) throw new MockError(401, "invalid_totp_code", "Invalid verification code");
    account.totpSecret = account.pendingTotpSecret;
    account.totpEnabled = true;
    account.pendingTotpSecret = null;
    account.recoveryCodes = newRecoveryCodes();
    challenges.delete(token);
    const outcome = nextStep(account, "totp");
    outcome.recovery_codes = account.recoveryCodes;
    return outcome;
  },

  "POST /auth/login/totp": async (body) => {
    const token = String(body["challenge_token"]);
    const { account } = requireChallenge(token, "totp");
    const code = body["code"] != null ? String(body["code"]) : null;
    const recoveryCode = body["recovery_code"] != null ? String(body["recovery_code"]) : null;
    let method: "totp" | "recovery_code" | null = null;
    if (code && account.totpSecret && (await verifyCode(account.totpSecret, code))) {
      method = "totp";
    } else if (recoveryCode) {
      const normalized = recoveryCode.trim().toLowerCase().replace(/-/g, "");
      const match = account.recoveryCodes.find((c) => c.replace(/-/g, "") === normalized);
      if (match) {
        account.recoveryCodes = account.recoveryCodes.filter((c) => c !== match);
        method = "recovery_code";
      }
    }
    if (!method) throw new MockError(401, "invalid_totp_code", "Invalid verification code");
    challenges.delete(token);
    return nextStep(account, method);
  },

  "POST /auth/refresh": (body) => {
    const refresh = String(body["refresh_token"] ?? "");
    const login = refreshTokens.get(refresh);
    const account = login ? accounts.get(login) : undefined;
    if (!account) throw new MockError(401, "invalid_token", "Invalid or expired token");
    refreshTokens.delete(refresh);
    return openSession(account);
  },

  "GET /auth/me": (_body, headers) => {
    const account = bearerLogin(headers);
    return {
      id: personId(account.login),
      kind: "user",
      login: account.login,
      full_name: account.fullName,
      role: account.role,
      university_id: UNIVERSITY_ID,
      university: { id: UNIVERSITY_ID, slug: UNIVERSITY.slug, name: UNIVERSITY.name },
      session_id: uuidFor(`session:${account.login}`),
    };
  },

  "POST /auth/logout": (_body, headers) => {
    const auth = headers.get("authorization") ?? "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    sessions.delete(token);
    return undefined;
  },

  // --- the demo university: structure, grades, students (DEMO-U2/U3/U4/U9) -------------

  // The site's pilot request (DEMO-W1 over DEMO-B5): accepted and kept nowhere, the
  // same 202 shape the API gives, with its per-address limit of 5 an hour.
  "POST /public/pilot-requests": (body) => {
    pilotRequests += 1;
    if (pilotRequests > 5) throw new MockError(429, "rate_limited", "Too many requests");
    if (body["consent"] !== true) throw new MockError(422, "validation_error", "Consent required");
    return { status: "received" };
  },

  "GET /structure/groups": (_body, headers) => visibleGroups(bearerLogin(headers)),

  "GET /structure/subjects": (_body, headers) => {
    bearerLogin(headers);
    return SUBJECTS;
  },

  "GET /structure/terms": (_body, headers, url) => {
    bearerLogin(headers);
    const on = url.searchParams.get("date") ?? url.searchParams.get("on");
    return TERMS.map((term) => termWithWeek(term, on));
  },

  "GET /structure/buildings": (_body, headers) => {
    bearerLogin(headers);
    return allBuildings();
  },

  "POST /structure/buildings": (body, headers) => {
    const actor = bearerLogin(headers);
    if (actor.role !== "university_admin") {
      throw new MockError(403, "forbidden", "Only the university admin adds a building");
    }
    const name = typeof body["name"] === "string" ? body["name"].trim() : "";
    if (!name || name.length > 255) {
      throw new MockError(422, "validation_error", "name must be 1..255 characters");
    }
    const mapsUrl = typeof body["maps_url"] === "string" ? body["maps_url"] : null;
    if (mapsUrl !== null && !mapsUrl.startsWith("https://")) {
      throw new MockError(422, "validation_error", "maps_url must be an https link");
    }
    if (allBuildings().some((b) => b.name === name)) {
      throw new MockError(409, "conflict", "A building with this name exists");
    }
    const created = { id: crypto.randomUUID(), name, maps_url: mapsUrl };
    extraBuildings.push(created);
    return created;
  },

  "GET /structure/rooms": (_body, headers, url) => {
    bearerLogin(headers);
    const building = url.searchParams.get("building_id");
    return allRooms()
      .filter((room) => !building || room.building_id === building)
      .map(({ id, building_id, name, capacity }) => ({
        id,
        building_id,
        name,
        capacity: capacity ?? null,
      }));
  },

  "POST /structure/rooms": (body, headers) => {
    const actor = bearerLogin(headers);
    if (actor.role !== "university_admin") {
      throw new MockError(403, "forbidden", "Only the university admin adds a room");
    }
    const buildingId = typeof body["building_id"] === "string" ? body["building_id"] : "";
    const building = allBuildings().find((b) => b.id === buildingId);
    if (!building) notFound();
    const name = typeof body["name"] === "string" ? body["name"].trim() : "";
    if (!name || name.length > 32) {
      throw new MockError(422, "validation_error", "name must be 1..32 characters");
    }
    const capacity = typeof body["capacity"] === "number" ? body["capacity"] : null;
    if (allRooms().some((r) => r.building_id === buildingId && r.name === name)) {
      throw new MockError(409, "conflict", "A room with this name exists in the building");
    }
    const created: Room = {
      id: crypto.randomUUID(),
      building_id: buildingId,
      building_name: building.name,
      name,
      capacity,
    };
    extraRooms.push(created);
    return { id: created.id, building_id: buildingId, name, capacity };
  },

  // DF2, DF10: the pair grid, a day's occupancy, free rooms by seats, one's own bookings.
  "GET /bookings/slots": (_body, headers) => {
    bearerLogin(headers);
    return bookings.slots();
  },

  "GET /bookings/day": (_body, headers, url) =>
    asBooker(bearerLogin(headers), (me) =>
      bookings.day(me, dateParam(url), url.searchParams.get("building_id") ?? undefined),
    ),

  "GET /bookings/free": (_body, headers, url) => {
    bearerLogin(headers);
    const slot = Number(url.searchParams.get("slot"));
    const seats = Number(url.searchParams.get("seats"));
    if (!Number.isInteger(slot) || !Number.isInteger(seats) || seats < 1) {
      throw new MockError(422, "validation_error", "slot and seats must be whole numbers");
    }
    try {
      return bookings.free(
        dateParam(url),
        slot,
        seats,
        url.searchParams.get("building_id") ?? undefined,
      );
    } catch (error) {
      if (error instanceof BookingError)
        throw new MockError(error.status, error.code, error.message);
      throw error;
    }
  },

  "GET /bookings/mine": (_body, headers) =>
    asBooker(bearerLogin(headers), (me) => {
      if (!canBookRole(me.role)) throw new MockError(403, "forbidden", "Forbidden");
      return bookings.mine(me, new Date());
    }),

  "POST /bookings": (body, headers) =>
    asBooker(bearerLogin(headers), (me) =>
      bookings.book(
        me,
        {
          room_id: String(body["room_id"] ?? ""),
          date: String(body["date"] ?? ""),
          slot: Number(body["slot"]),
          purpose: typeof body["purpose"] === "string" ? body["purpose"] : "",
        },
        new Date(),
      ),
    ),

  // Whole university for every role, without saying whose class it is, like the API.
  "GET /structure/rooms/occupancy": (_body, headers, url) => {
    bearerLogin(headers);
    const q = url.searchParams;
    const slots = new Map<string, RoomSlotOut>();
    for (const l of LESSONS) {
      if (!l.room || l.term.id !== q.get("term_id")) continue;
      if (q.get("building_id") && q.get("building_id") !== l.room.building_id) continue;
      const slot: RoomSlotOut = {
        room_id: l.room.id,
        lesson_type: l.lesson_type,
        weekday: l.weekday,
        starts_at: l.starts_at,
        ends_at: l.ends_at,
        week_parity: l.week_parity,
      };
      slots.set(Object.values(slot).join("|"), slot);
    }
    return [...slots.values()];
  },

  // Floor plans (FE8, U5): the B6 contract in docs/plans/U5.md, kept in memory.
  "GET /structure/floor-plans": (_body, headers, url) => {
    bearerLogin(headers);
    return floorPlans.list(url.searchParams.get("building_id") ?? "");
  },

  "GET /structure/lessons": (_body, headers, url) => {
    const q = url.searchParams;
    return visibleLessons(bearerLogin(headers)).filter(
      (l) =>
        (!q.get("term_id") || q.get("term_id") === l.term.id) &&
        (!q.get("group_id") || q.get("group_id") === l.group.id) &&
        (!q.get("subject_id") || q.get("subject_id") === l.subject.id) &&
        (!q.get("teacher_id") || q.get("teacher_id") === l.teacher.id) &&
        (!q.get("lesson_type") || q.get("lesson_type") === l.lesson_type) &&
        (!q.get("weekday") || Number(q.get("weekday")) === l.weekday),
    );
  },

  "GET /grades": (_body, headers, url) => {
    const actor = bearerLogin(headers);
    const q = url.searchParams;
    const groups = new Set(visibleGroups(actor).map((g) => g.id));
    const self = actor.role === "student" || actor.role === "group_leader";
    return listGrades({
      group_id: q.get("group_id"),
      subject_id: q.get("subject_id"),
      term_id: q.get("term_id"),
      student_id: self ? personId(actor.login) : q.get("student_id"),
    }).filter((row) => groups.has(row.group_id));
  },

  "GET /grades/chain": async (_body, headers) => {
    if (!canVerifyChain(bearerLogin(headers))) {
      throw new MockError(403, "forbidden", "Only the rectorate and the university admin");
    }
    const chain = await verifyChain();
    return { ...chain, unlogged_grades: 0 };
  },

  // DF11: the demo university has no mass-correction burst (only `demo-burst`, a
  // server-side command, creates one) — the honest answer here is always none.
  "GET /grades/anomalies": (_body, headers) => {
    if (!canVerifyChain(bearerLogin(headers))) {
      throw new MockError(403, "forbidden", "Only the rectorate and the university admin");
    }
    return [];
  },

  "GET /ratings/departments": (_body, headers, url) => {
    const actor = bearerLogin(headers);
    if (!seesDepartmentBest(actor)) throw new MockError(403, "forbidden", "Not for this role");
    const term = TERMS.find((t) => t.id === url.searchParams.get("term_id")) ?? notFound();
    return myDepartments(actor)
      .flatMap((id) => departmentBest(id, term.id))
      .map(({ student, average }) => {
        const place = studyPlace(student.group_id) ?? notFound();
        return {
          department: place.department,
          student_id: student.id,
          full_name: student.full_name,
          group_code: place.group_code,
          average,
          photo: profiles.read(student.id, false).photo,
        };
      });
  },

  "GET /students/me": (_body, headers) => {
    const actor = bearerLogin(headers);
    if (actor.role !== "student" && actor.role !== "group_leader") {
      throw new MockError(403, "forbidden", "Students only");
    }
    const place = studyPlace(ownGroup(actor)?.id ?? "");
    if (!place) throw new MockError(404, "no_group", "The student is not in a group yet");
    return place;
  },

  "GET /students/me/profile": (_body, headers) => {
    const { id, group } = studentSelf(headers);
    return profileOut(id, group, true);
  },

  // DF9: the exam slider's forecast, only my own, same arithmetic as the API (`demo/forecast.ts`).
  "GET /students/me/forecast": (_body, headers, url) => {
    const { id, group } = studentSelf(headers);
    const term = TERMS.find((t) => t.id === url.searchParams.get("term_id")) ?? notFound();
    return {
      term_id: term.id,
      scale: FORECAST_SCALE,
      subjects: subjectForecasts(id, group, term.id),
    };
  },

  "PUT /students/me/profile": (body, headers) => {
    const { id, group } = studentSelf(headers);
    if (!profiles.save(id, body)) throw new MockError(422, "validation_error", "Invalid profile");
    return profileOut(id, group, true);
  },

  "PUT /students/me/photo": (body, headers) => {
    const { id } = studentSelf(headers);
    const photo = profiles.savePhoto(id, String(body["photo"] ?? ""));
    if (!photo) throw new MockError(422, "bad_photo", "A small JPEG is expected");
    return { photo };
  },

  "DELETE /students/me/photo": (_body, headers) => {
    profiles.removePhoto(studentSelf(headers).id);
  },

  // DF7: the cosmetics shop. Students and group leaders only, and only their own shop.
  "GET /shop": (_body, headers) => asShopper(headers, (id) => shop.my(id)),

  "POST /shop/purchases": (body, headers) =>
    asShopper(headers, (id) => shop.buy(id, String(body["item_id"] ?? ""))),

  "PUT /shop/equipped": (body, headers) =>
    asShopper(headers, (id) =>
      shop.equip(
        id,
        body["kind"] as ItemKind,
        body["item_id"] === null ? null : String(body["item_id"] ?? ""),
      ),
    ),

  "GET /students": (_body, headers, url) => {
    const actor = bearerLogin(headers);
    const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
    const group = url.searchParams.get("group_id");
    const groups = new Set(rosterGroups(actor).map((g) => g.id));
    // Search and order by the name the person sees: "akhm" finds Ахметов in English.
    const locale = localeOf(headers);
    const shown = (s: (typeof STUDENTS)[number]) => personName(s.full_name, locale);
    return STUDENTS.filter((s) => groups.has(s.group_id))
      .filter((s) => !group || s.group_id === group)
      .filter(
        (s) =>
          !q ||
          s.full_name.toLowerCase().includes(q) ||
          shown(s).toLowerCase().includes(q) ||
          s.login.toLowerCase().includes(q),
      )
      .sort((a, b) => shown(a).localeCompare(shown(b), locale))
      .map(studentOut);
  },
};

const STAFF_WIDE: ReadonlySet<UniversityRole> = new Set([
  "dean_office",
  "rectorate",
  "university_admin",
]);

function ownGroup(actor: AccountState): Group | undefined {
  return actor.groupCode ? groupByCode(actor.groupCode) : undefined;
}

function taughtBy(actor: AccountState): Lesson[] {
  const id = personId(actor.login);
  return LESSONS.filter((l) => l.teacher.id === id);
}

/** Groups a person may open: their own, the ones they teach or curate, or all for the dean's office and above. */
function visibleGroups(actor: AccountState): Group[] {
  if (STAFF_WIDE.has(actor.role)) return [...GROUPS];
  const own = ownGroup(actor);
  if (own) return [own];
  const id = personId(actor.login);
  const taught = new Set(taughtBy(actor).map((l) => l.group.id));
  return GROUPS.filter((g) => g.curator?.id === id || taught.has(g.id));
}

/** Groups whose logins a person may see (`sees_roster_logins`): curated ones, or all for the dean's office and above. */
function rosterGroups(actor: AccountState): Group[] {
  if (STAFF_WIDE.has(actor.role)) return [...GROUPS];
  const id = personId(actor.login);
  return GROUPS.filter((g) => g.curator?.id === id);
}

/** Teachers see what they teach; students, curators and the dean's office the full timetable of their groups. */
function visibleLessons(actor: AccountState): Lesson[] {
  if (actor.role === "teacher") return taughtBy(actor);
  const groups = new Set(visibleGroups(actor).map((g) => g.id));
  return LESSONS.filter((l) => groups.has(l.group.id));
}

/** `rating:department_best` in `app/auth/permissions.py`. */
function seesDepartmentBest(actor: AccountState): boolean {
  return actor.role === "teacher" || STAFF_WIDE.has(actor.role);
}

/** `grades:signals` (DF9): everyone who already sees the group's rating, minus the students. */
function seesSignals(actor: AccountState): boolean {
  return actor.role === "teacher" || actor.role === "curator" || STAFF_WIDE.has(actor.role);
}

function myDepartments(actor: AccountState): string[] {
  return [...new Set(visibleGroups(actor).map((g) => g.department_id))];
}

/** The home page names this student as a department's best, so the profile opens (DF6). */
function namedAsBest(actor: AccountState, studentId: string): boolean {
  return (
    seesDepartmentBest(actor) &&
    myDepartments(actor).some((id) =>
      TERMS.some((term) =>
        departmentBest(id, term.id).some(({ student }) => student.id === studentId),
      ),
    )
  );
}

function canVerifyChain(actor: AccountState): boolean {
  return actor.role === "rectorate" || actor.role === "university_admin";
}

function studentOut(s: (typeof STUDENTS)[number]) {
  return {
    id: s.id,
    full_name: s.full_name,
    login: s.login,
    group_id: s.group_id,
    group_code: groupById(s.group_id)?.code ?? "",
  };
}

const profiles = createProfileStore(PROFILES);
const shop = createShopStore(earnedFor, seededFrame, seededTheme);

/** The signed-in student; everyone else is refused, as `profile:edit` does. */
function studentSelf(headers: Headers) {
  const actor = bearerLogin(headers);
  if (actor.role !== "student" && actor.role !== "group_leader") {
    throw new MockError(403, "forbidden", "Students only");
  }
  return { id: personId(actor.login), group: ownGroup(actor)?.id ?? "" };
}

function profileOut(id: string, groupId: string, own: boolean) {
  const place = studyPlace(groupId);
  return {
    student_id: id,
    full_name: studentById(id)?.full_name ?? null,
    group_code: place?.group_code ?? null,
    course: place?.course ?? null,
    department: place?.department ?? null,
    faculty: place?.faculty ?? null,
    ...profiles.read(id, own),
    // DF7: what the student wears, shown to anyone who may see the profile, not just them.
    cosmetics: shop.cosmeticsOf(id),
  };
}

/** `asShopper` runs a shop call as the signed-in student, turning its errors into API ones. */
function asShopper<T>(headers: Headers, run: (studentId: string) => T): T {
  const { id } = studentSelf(headers);
  try {
    return run(id);
  } catch (error) {
    if (error instanceof ShopError) throw new MockError(error.status, error.code, error.message);
    throw error;
  }
}

function notFound(): never {
  throw new MockError(404, "not_found", "Not found");
}

function actorOf(actor: AccountState) {
  return { id: personId(actor.login), fullName: actor.fullName, role: actor.role };
}

/** `_reason` in `grades.py`: an admin correcting someone else's class must say why. */
function reasonFor(actor: AccountState, body: Record<string, unknown>): string | null {
  const reason = typeof body["reason"] === "string" ? body["reason"].trim() : "";
  if (actor.role === "university_admin" && !reason) {
    throw new MockError(422, "reason_required", "A university admin must give a reason");
  }
  return reason || null;
}

function pointsFrom(body: Record<string, unknown>): number {
  const points = Number(body["points"]);
  if (!Number.isInteger(points) || points < 0 || points > 100) {
    throw new MockError(422, "invalid_points", "Points must be 0 to 100");
  }
  return points;
}

type DynamicHandler = (
  params: Record<string, string>,
  body: Record<string, unknown>,
  headers: Headers,
  url: URL,
) => unknown;

interface DynamicRoute {
  method: string;
  segments: readonly string[];
  handler: DynamicHandler;
}

function route(method: string, path: string, handler: DynamicHandler): DynamicRoute {
  return { method, segments: path.split("/").filter(Boolean), handler };
}

const MILESTONES: ReadonlySet<string> = new Set<MilestoneKind>(["midterm1", "midterm2", "exam"]);

const DYNAMIC_ROUTES: readonly DynamicRoute[] = [
  route("DELETE", "/bookings/:id", (params, _body, headers) => {
    asBooker(bearerLogin(headers), (me) => bookings.cancel(me, params["id"] ?? "", new Date()));
    return undefined;
  }),
  route("PUT", "/structure/floor-plans/:building_id/:floor", (params, body, headers) => {
    const actor = bearerLogin(headers);
    if (actor.role !== "university_admin") {
      throw new MockError(403, "forbidden", "Only the university admin edits floor plans");
    }
    const buildingId = params["building_id"] ?? "";
    const floor = Number(params["floor"]);
    if (!allBuildings().some((b) => b.id === buildingId) || !Number.isInteger(floor)) notFound();
    try {
      return floorPlans.put(buildingId, floor, body as unknown as FloorPlanIn);
    } catch (error) {
      if (error instanceof FloorPlanError) {
        throw new MockError(
          error.status,
          error.status === 409 ? "conflict" : (error.code ?? "validation_error"),
          error.message,
        );
      }
      throw error;
    }
  }),
  route("PATCH", "/structure/buildings/:building_id", (params, body, headers) => {
    const actor = bearerLogin(headers);
    if (actor.role !== "university_admin") {
      throw new MockError(403, "forbidden", "Only the university admin renames a building");
    }
    const id = params["building_id"] ?? "";
    const current = allBuildings().find((b) => b.id === id);
    if (!current) notFound();
    const hasName = "name" in body;
    const hasLink = "maps_url" in body;
    if (!hasName && !hasLink) throw new MockError(422, "validation_error", "send name or maps_url");
    const name = hasName && typeof body["name"] === "string" ? body["name"].trim() : current.name;
    if (!name || name.length > 255) {
      throw new MockError(422, "validation_error", "name must be 1..255 characters");
    }
    const link = hasLink ? body["maps_url"] : current.maps_url;
    if (
      link !== null &&
      (typeof link !== "string" || !link.startsWith("https://") || link.length > 512)
    ) {
      throw new MockError(422, "validation_error", "maps_url must be an https link");
    }
    if (allBuildings().some((b) => b.id !== id && b.name === name)) {
      throw new MockError(409, "conflict", "A building with this name exists");
    }
    const extra = extraBuildings.find((b) => b.id === id);
    if (extra) {
      extra.name = name;
      extra.maps_url = link;
    } else {
      renamedBuildings.set(id, name);
      linkedBuildings.set(id, link);
    }
    return { id, name, maps_url: link };
  }),
  route("DELETE", "/structure/buildings/:building_id", (params, _body, headers) => {
    const actor = bearerLogin(headers);
    if (actor.role !== "university_admin") {
      throw new MockError(403, "forbidden", "Only the university admin removes a building");
    }
    const id = params["building_id"] ?? "";
    if (!allBuildings().some((b) => b.id === id)) notFound();
    if (allRooms().some((r) => r.building_id === id)) {
      throw new MockError(
        409,
        "building_has_rooms",
        "The building has rooms and cannot be removed",
      );
    }
    const index = extraBuildings.findIndex((b) => b.id === id);
    if (index >= 0) extraBuildings.splice(index, 1);
    renamedBuildings.delete(id);
    return undefined;
  }),
  route("DELETE", "/structure/rooms/:room_id", (params, _body, headers) => {
    const actor = bearerLogin(headers);
    if (actor.role !== "university_admin") {
      throw new MockError(403, "forbidden", "Only the university admin removes a room");
    }
    const id = params["room_id"] ?? "";
    const room = allRooms().find((r) => r.id === id);
    if (!room) notFound();
    if (bookings.hasAny(id)) {
      throw new MockError(409, "room_has_bookings", "The room has bookings and cannot be removed");
    }
    floorPlans.unlinkRoom(room.building_id, id);
    const extraIndex = extraRooms.findIndex((r) => r.id === id);
    if (extraIndex >= 0) extraRooms.splice(extraIndex, 1);
    else deletedRooms.add(id);
    return undefined;
  }),
  route("GET", "/structure/groups/:id", (params, _body, headers) => {
    return visibleGroups(bearerLogin(headers)).find((g) => g.id === params["id"]) ?? notFound();
  }),

  route("GET", "/structure/groups/:id/members", (params, _body, headers) => {
    const actor = bearerLogin(headers);
    const group = visibleGroups(actor).find((g) => g.id === params["id"]) ?? notFound();
    const logins = rosterGroups(actor).some((g) => g.id === group.id) || actor.role === "teacher";
    const locale = localeOf(headers);
    return STUDENTS.filter((s) => s.group_id === group.id)
      .sort((a, b) =>
        personName(a.full_name, locale).localeCompare(personName(b.full_name, locale), locale),
      )
      .map((s) => ({ id: s.id, full_name: s.full_name, login: logins ? s.login : null }));
  }),

  route("GET", "/ratings/groups/:id", (params, _body, headers, url) => {
    const actor = bearerLogin(headers);
    const group = visibleGroups(actor).find((g) => g.id === params["id"]) ?? notFound();
    const term = TERMS.find((t) => t.id === url.searchParams.get("term_id")) ?? notFound();
    const rating = groupRating(group.id, term.id);
    const self = actor.role === "student" || actor.role === "group_leader";
    const rows = self ? asClassmate(rating, personId(actor.login)) : rating;
    return {
      group_id: group.id,
      group_code: group.code,
      term_id: term.id,
      min_grades: MIN_GRADES,
      attention_below: LOW_AVERAGE,
      entries: rows.map((row) => ({
        ...row,
        photo: row.hidden ? null : profiles.read(row.student_id, false).photo,
        frame: shop.cosmeticsOf(row.student_id).frame,
        theme: shop.cosmeticsOf(row.student_id).theme,
      })),
    };
  }),

  route("GET", "/ratings/groups/:id/signals", (params, _body, headers, url) => {
    const actor = bearerLogin(headers);
    if (!seesSignals(actor)) throw new MockError(403, "forbidden", "Not for this role");
    const group = visibleGroups(actor).find((g) => g.id === params["id"]) ?? notFound();
    const term = TERMS.find((t) => t.id === url.searchParams.get("term_id")) ?? notFound();
    return {
      group_id: group.id,
      group_code: group.code,
      term_id: term.id,
      recent_days: RECENT_DAYS,
      min_grades: ENOUGH,
      drop_at_least: DROP_POINTS,
      entries: groupSignals(group.id, term.id),
    };
  }),

  route("GET", "/structure/subjects/:id", (params, _body, headers) => {
    bearerLogin(headers);
    return SUBJECTS.find((s) => s.id === params["id"]) ?? notFound();
  }),

  route("GET", "/structure/terms/:id", (params, _body, headers) => {
    bearerLogin(headers);
    const term = TERMS.find((t) => t.id === params["id"]) ?? notFound();
    return termWithWeek(term, null);
  }),

  route("GET", "/structure/lessons/:id", (params, _body, headers) => {
    return visibleLessons(bearerLogin(headers)).find((l) => l.id === params["id"]) ?? notFound();
  }),

  route("GET", "/students/:id", (params, _body, headers) => {
    const actor = bearerLogin(headers);
    const student = studentById(params["id"] ?? "");
    const groups = new Set(rosterGroups(actor).map((g) => g.id));
    if (!student || !groups.has(student.group_id)) notFound();
    const curator = groupById(student.group_id)?.curator ?? null;
    return {
      ...studentOut(student),
      curator_id: curator?.id ?? null,
      curator_name: curator?.full_name ?? null,
    };
  }),

  route("GET", "/students/:id/profile", (params, _body, headers) => {
    const actor = bearerLogin(headers);
    const student = studentById(params["id"] ?? "");
    const own = student?.id === personId(actor.login);
    const groups = new Set(visibleGroups(actor).map((g) => g.id));
    if (!student || !(own || groups.has(student.group_id) || namedAsBest(actor, student.id))) {
      notFound();
    }
    return profileOut(student.id, student.group_id, own);
  }),

  route("PUT", "/grades/:student_id/lessons/:lesson_id", async (params, body, headers) => {
    const actor = bearerLogin(headers);
    const lesson = LESSONS.find((l) => l.id === params["lesson_id"]) ?? notFound();
    const student = studentById(params["student_id"] ?? "");
    if (!student || student.group_id !== lesson.group.id) notFound();
    const teachesIt = lesson.teacher.id === personId(actor.login);
    if (!teachesIt && actor.role !== "university_admin") {
      throw new MockError(403, "forbidden", "Only the teacher of this class sets its grades");
    }
    const reason = teachesIt ? null : reasonFor(actor, body);
    const points = pointsFrom(body);
    const heldOn = String(body["held_on"] ?? "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(heldOn)) {
      throw new MockError(422, "invalid_date", "held_on must be YYYY-MM-DD");
    }
    return saveGrade(
      {
        studentId: student.id,
        subjectId: lesson.subject.id,
        termId: lesson.term.id,
        kind: "class",
        lessonId: lesson.id,
        heldOn,
        points,
      },
      actorOf(actor),
      reason,
    );
  }),

  route("PUT", "/grades/:student_id/subjects/:subject_id/:kind", async (params, body, headers) => {
    const actor = bearerLogin(headers);
    const kind = params["kind"] ?? "";
    if (!MILESTONES.has(kind)) notFound();
    const student = studentById(params["student_id"] ?? "") ?? notFound();
    const subjectId = params["subject_id"] ?? "";
    const id = personId(actor.login);
    const teachesIt = LESSONS.some(
      (l) => l.group.id === student.group_id && l.subject.id === subjectId && l.teacher.id === id,
    );
    if (!teachesIt && actor.role !== "university_admin") {
      throw new MockError(403, "forbidden", "Only a teacher of this subject sets its grades");
    }
    return saveGrade(
      {
        studentId: student.id,
        subjectId,
        termId: String(body["term_id"] ?? ""),
        kind: kind as MilestoneKind,
        lessonId: null,
        heldOn: null,
        points: pointsFrom(body),
      },
      actorOf(actor),
      teachesIt ? null : reasonFor(actor, body),
    );
  }),

  route("GET", "/grades/:grade_id/history", async (params, _body, headers) => {
    const actor = bearerLogin(headers);
    const grade = gradeById(params["grade_id"] ?? "") ?? notFound();
    const groups = new Set(visibleGroups(actor).map((g) => g.id));
    const self = actor.role === "student" || actor.role === "group_leader";
    if (!groups.has(grade.group_id) || (self && grade.student_id !== personId(actor.login))) {
      notFound();
    }
    const links = canVerifyChain(actor);
    await hashed();
    return {
      grade,
      events: eventsOf(grade.id).map((e) => ({
        seq: e.seq,
        occurred_at: e.occurred_at,
        actor_id: e.actor_id,
        actor_name: e.actor_name,
        actor_role: e.actor_role,
        old_points: e.old_points,
        new_points: e.new_points,
        reason: e.reason,
        prev_hash: links ? e.prev_hash : null,
        hash: links ? e.hash : null,
      })),
      intact: await chainIntact(grade.id),
    };
  }),
];

function matchDynamic(
  method: string,
  pathname: string,
): { handler: DynamicHandler; params: Record<string, string> } | null {
  const pathSegments = pathname.split("/").filter(Boolean);
  for (const candidate of DYNAMIC_ROUTES) {
    if (candidate.method !== method || candidate.segments.length !== pathSegments.length) continue;
    const params: Record<string, string> = {};
    let matched = true;
    for (let i = 0; i < candidate.segments.length; i++) {
      const routeSegment = candidate.segments[i] ?? "";
      const pathSegment = pathSegments[i] ?? "";
      if (routeSegment.startsWith(":"))
        params[routeSegment.slice(1)] = decodeURIComponent(pathSegment);
      else if (routeSegment !== pathSegment) {
        matched = false;
        break;
      }
    }
    if (matched) return { handler: candidate.handler, params };
  }
  return null;
}

async function delay(): Promise<void> {
  // Skipped under Vitest so the flow tests run at full speed; real browsers still feel
  // the small wait that makes loading spinners visible, same as talking to a real API.
  if (import.meta.env.MODE === "test") return;
  await new Promise((resolve) => setTimeout(resolve, 150 + Math.random() * 250));
}

/** Drop-in `fetch` for `createApiClient({ fetch: demoFetch })` when `VITE_DEMO=1`. */
export async function demoFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  await ready;
  await delay();
  const href = input instanceof Request ? input.url : input.toString();
  // A relative path (as a direct caller, or a test, might pass) resolves against the
  // page like a real `fetch` would; `createApiClient` itself only ever sends absolute
  // URLs, so `location` always exists by the time that path runs.
  const base = typeof location === "undefined" ? "http://localhost/" : location.href;
  const url = new URL(href, base);
  const method = (init?.method ?? "GET").toUpperCase();
  const key = `${method} ${url.pathname}`;
  const headers = new Headers(init?.headers);
  const body = typeof init?.body === "string" && init.body !== "" ? JSON.parse(init.body) : {};

  const staticHandler = ROUTES[key];
  const dynamic = staticHandler ? null : matchDynamic(method, url.pathname);
  const call: (() => Promise<unknown> | unknown) | null = staticHandler
    ? () => staticHandler(body, headers, url)
    : dynamic
      ? () => dynamic.handler(dynamic.params, body, headers, url)
      : null;
  if (!call) {
    return new Response(JSON.stringify({ message: "Not found", code: "not_found" }), {
      status: 404,
      headers: { "content-type": "application/json" },
    });
  }
  try {
    const result = await call();
    if (result === undefined) return new Response(null, { status: 204 });
    return new Response(JSON.stringify(localizeBody(result, localeOf(headers))), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  } catch (cause) {
    if (cause instanceof MockError) {
      return new Response(JSON.stringify({ message: cause.message, code: cause.code }), {
        status: cause.status,
        headers: { "content-type": "application/json" },
      });
    }
    throw cause;
  }
}
