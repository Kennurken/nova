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
import { DEMO_ACCOUNTS, DEMO_PASSWORD, DEMO_UNIVERSITY, type DemoAccount } from "./accounts";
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

/**
 * A stable, real-shaped (version 4) UUID derived from `seed` — not cryptographically
 * random, but not a visibly fake placeholder either: FNV-1a seeds a 32-bit xorshift,
 * which (unlike a plain LCG's low bits) gives each output byte a good spread.
 */
function uuidFor(seed: string): string {
  let state = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    state ^= seed.charCodeAt(i);
    state = Math.imul(state, 0x01000193);
  }
  state >>>= 0;
  if (state === 0) state = 0x9e3779b9;

  const bytes = new Uint8Array(16);
  for (let i = 0; i < 16; i++) {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    bytes[i] = state & 0xff;
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40; // version 4
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80; // RFC 4122 variant
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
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

type Handler = (body: Record<string, unknown>, headers: Headers) => Promise<unknown> | unknown;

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
      id: uuidFor(`account:${account.login}`),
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
};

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
  const key = `${(init?.method ?? "GET").toUpperCase()} ${url.pathname}`;
  const handler = ROUTES[key];
  if (!handler) {
    return new Response(JSON.stringify({ message: "Not found", code: "not_found" }), {
      status: 404,
      headers: { "content-type": "application/json" },
    });
  }
  const headers = new Headers(init?.headers);
  const body = typeof init?.body === "string" && init.body !== "" ? JSON.parse(init.body) : {};
  try {
    const result = await handler(body, headers);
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
