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

import { isAtLeast, type UniversityRole } from "@zofu/types";
import { educationWeek } from "../lib/weeks";
import { DEMO_ACCOUNTS, DEMO_PASSWORD, DEMO_UNIVERSITY, type DemoAccount } from "./accounts";
import { accountId, uuidFor } from "./ids";
import {
  GROUP,
  LESSON,
  SUBJECT,
  TERM,
  gradeHistory,
  lessonOut,
  listGrades,
  members,
  setClassGrade,
} from "./structureFixtures";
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

const accounts = new Map<string, AccountState>(
  DEMO_ACCOUNTS.map((a: DemoAccount) => [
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

class MockError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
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
    const otpauthUri = `otpauth://totp/Zofu:${encodeURIComponent(account.login)}?secret=${secret}&issuer=Zofu`;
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
      id: accountId(account.login),
      kind: "user",
      login: account.login,
      role: account.role,
      university_id: UNIVERSITY_ID,
      session_id: uuidFor(`session:${account.login}`),
    };
  },

  "POST /auth/logout": (_body, headers) => {
    const auth = headers.get("authorization") ?? "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    sessions.delete(token);
    return undefined;
  },

  // --- structure & grades (DEMO-U3): one group, one subject, one weekly lesson -------

  "GET /structure/groups": () => [
    {
      id: GROUP.id,
      code: GROUP.code,
      department_id: GROUP.department_id,
      curator: {
        id: accountId("c.kassymova"),
        full_name: accounts.get("c.kassymova")?.fullName ?? null,
      },
    },
  ],

  "GET /structure/subjects": () => [
    {
      id: SUBJECT.id,
      code: SUBJECT.code,
      name: SUBJECT.name,
      department_id: SUBJECT.department_id,
    },
  ],

  "GET /structure/terms": (_body, _headers, url) => {
    const on = url.searchParams.get("date");
    const week = on ? educationWeek(TERM.starts_on, TERM.ends_on, on) : null;
    const weeks = educationWeek(TERM.starts_on, TERM.ends_on, TERM.ends_on)?.number ?? 1;
    return [{ ...TERM, weeks, week }];
  },

  "GET /structure/lessons": (_body, _headers, url) => {
    const q = url.searchParams;
    const matches =
      (!q.get("term_id") || q.get("term_id") === TERM.id) &&
      (!q.get("group_id") || q.get("group_id") === GROUP.id) &&
      (!q.get("subject_id") || q.get("subject_id") === SUBJECT.id) &&
      (!q.get("teacher_id") || q.get("teacher_id") === accountId("t.abenov")) &&
      (!q.get("lesson_type") || q.get("lesson_type") === LESSON.lesson_type) &&
      (!q.get("weekday") || Number(q.get("weekday")) === LESSON.weekday);
    return matches ? [lessonOut()] : [];
  },

  "GET /grades": (_body, _headers, url) => {
    const q = url.searchParams;
    return listGrades({
      group_id: q.get("group_id") ?? undefined,
      subject_id: q.get("subject_id") ?? undefined,
      term_id: q.get("term_id") ?? undefined,
      student_id: q.get("student_id") ?? undefined,
    });
  },
};

const CAN_WRITE_GRADES: ReadonlySet<UniversityRole> = new Set([
  "teacher",
  "curator",
  "dean_office",
  "university_admin",
]);

type DynamicHandler = (
  params: Record<string, string>,
  body: Record<string, unknown>,
  headers: Headers,
) => unknown;

interface DynamicRoute {
  method: string;
  segments: readonly string[];
  handler: DynamicHandler;
}

function route(method: string, path: string, handler: DynamicHandler): DynamicRoute {
  return { method, segments: path.split("/").filter(Boolean), handler };
}

const DYNAMIC_ROUTES: readonly DynamicRoute[] = [
  route("GET", "/structure/groups/:id/members", (params) => {
    if (params["id"] !== GROUP.id) throw new MockError(404, "not_found", "Not found");
    return members();
  }),

  route("PUT", "/grades/:student_id/lessons/:lesson_id", (params, body, headers) => {
    const actor = bearerLogin(headers);
    if (!CAN_WRITE_GRADES.has(actor.role)) {
      throw new MockError(403, "forbidden", "Only the teacher of this class sets its grades");
    }
    const reason = typeof body["reason"] === "string" ? body["reason"].trim() : "";
    if (actor.role === "university_admin" && !reason) {
      throw new MockError(422, "reason_required", "A university admin must give a reason");
    }
    const points = Number(body["points"]);
    const heldOn = String(body["held_on"] ?? "");
    if (!Number.isInteger(points) || points < 0 || points > 100) {
      throw new MockError(422, "invalid_points", "Points must be 0 to 100");
    }
    return setClassGrade(
      params["student_id"] ?? "",
      params["lesson_id"] ?? "",
      heldOn,
      points,
      { id: accountId(actor.login), fullName: actor.fullName, role: actor.role },
      reason || null,
    );
  }),

  route("GET", "/grades/:grade_id/history", (params) => {
    const history = gradeHistory(params["grade_id"] ?? "");
    if (!history) throw new MockError(404, "not_found", "Not found");
    return history;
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
      ? () => dynamic.handler(dynamic.params, body, headers)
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
    return new Response(JSON.stringify(result), {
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
