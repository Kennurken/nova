import { beforeEach, describe, expect, it, vi } from "vitest";
import { currentCode } from "./totp";

async function post(path: string, body: unknown, token?: string): Promise<Response> {
  const { demoFetch } = await import("./mockApi");
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (token) headers["authorization"] = `Bearer ${token}`;
  return demoFetch(`https://zofu.demo${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

interface MockBody {
  status?: string;
  challenge_token?: string | null;
  tokens?: { access_token: string; refresh_token: string; expires_in: number } | null;
  recovery_codes?: string[] | null;
  code?: string;
  secret?: string;
  login?: string;
  id?: string;
  session_id?: string;
  university_id?: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

async function json(response: Response): Promise<MockBody> {
  const text = await response.text();
  return text ? (JSON.parse(text) as MockBody) : {};
}

/** Unwraps a value the test just asserted is there, instead of a `!` assertion. */
function required<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`expected ${what}`);
  return value;
}

beforeEach(() => {
  vi.resetModules();
});

describe("demoFetch with a relative URL", () => {
  it("resolves against the page instead of throwing", async () => {
    const { demoFetch } = await import("./mockApi");
    const res = await demoFetch("/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ university: "demo", login: "t.abenov", password: "wrong" }),
    });
    expect(res.status).toBe(401);
  });
});

describe("demoFetch /auth/login", () => {
  it("signs a student straight in: no forced change, no TOTP", async () => {
    const res = await post("/auth/login", {
      university: "demo",
      login: "st.se241.01",
      password: "demo-password-2026",
    });
    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body.status).toBe("ok");
    expect(required(body.tokens, "tokens").access_token).toBeTruthy();
  });

  it("requires TOTP for an already-enrolled teacher", async () => {
    const res = await post("/auth/login", {
      university: "demo",
      login: "t.abenov",
      password: "demo-password-2026",
    });
    const body = await json(res);
    expect(body.status).toBe("totp_required");
    expect(body.challenge_token).toBeTruthy();
    expect(body.tokens).toBeNull();
  });

  it("rejects a wrong password", async () => {
    const res = await post("/auth/login", {
      university: "demo",
      login: "t.abenov",
      password: "nope",
    });
    expect(res.status).toBe(401);
    expect((await json(res)).code).toBe("invalid_credentials");
  });

  it("rejects an unknown university", async () => {
    const res = await post("/auth/login", {
      university: "other",
      login: "t.abenov",
      password: "demo-password-2026",
    });
    expect(res.status).toBe(401);
  });
});

describe("demoFetch TOTP second factor", () => {
  it("completes sign-in with a correct code and opens a session", async () => {
    const login = await post("/auth/login", {
      university: "demo",
      login: "t.abenov",
      password: "demo-password-2026",
    });
    const { challenge_token } = await json(login);

    // The mock's secret for this account is derived deterministically from the login,
    // the same function `DemoHint` uses to show the live code — read it from `accounts.ts`.
    const { findAccount } = await import("./accounts");
    const account = required(findAccount("t.abenov"), "t.abenov fixture");
    const code = await currentCode(required(account.totpSecret, "t.abenov totpSecret"));

    const res = await post("/auth/login/totp", { challenge_token, code });
    const body = await json(res);
    expect(body.status).toBe("ok");
    expect(required(body.tokens, "tokens").access_token).toBeTruthy();
  });

  it("rejects a wrong code without consuming the challenge", async () => {
    const login = await post("/auth/login", {
      university: "demo",
      login: "t.abenov",
      password: "demo-password-2026",
    });
    const { challenge_token } = await json(login);
    const res = await post("/auth/login/totp", { challenge_token, code: "000000" });
    expect(res.status).toBe(401);
    expect((await json(res)).code).toBe("invalid_totp_code");
  });
});

describe("demoFetch onboarding (t.new)", () => {
  it("walks forced password change, TOTP enrolment and a session", async () => {
    const login = await post("/auth/login", {
      university: "demo",
      login: "t.new",
      password: "demo-password-2026",
    });
    const step1 = await json(login);
    expect(step1.status).toBe("password_change_required");

    const changed = await post("/auth/password/initial", {
      challenge_token: step1.challenge_token,
      new_password: "a-very-long-new-password",
    });
    const step2 = await json(changed);
    expect(step2.status).toBe("totp_enrollment_required");

    const enroll = await post("/auth/totp/enroll", { challenge_token: step2.challenge_token });
    const { secret } = await json(enroll);
    const code = await currentCode(required(secret, "enrollment secret"));

    const confirmed = await post("/auth/totp/enroll/confirm", {
      challenge_token: step2.challenge_token,
      code,
    });
    const step3 = await json(confirmed);
    expect(step3.status).toBe("ok");
    expect(step3.recovery_codes).toHaveLength(10);
  });

  it("refuses a new password that is too short", async () => {
    const login = await post("/auth/login", {
      university: "demo",
      login: "t.new",
      password: "demo-password-2026",
    });
    const { challenge_token } = await json(login);
    const res = await post("/auth/password/initial", { challenge_token, new_password: "short" });
    expect(res.status).toBe(422);
    expect((await json(res)).code).toBe("password_too_short");
  });
});

describe("demoFetch /auth/me and /auth/logout", () => {
  it("returns the signed-in account and then revokes it", async () => {
    const login = await post("/auth/login", {
      university: "demo",
      login: "st.se241.01",
      password: "demo-password-2026",
    });
    const tokens = required((await json(login)).tokens, "tokens");

    const { demoFetch } = await import("./mockApi");
    const me = await demoFetch("https://zofu.demo/auth/me", {
      method: "GET",
      headers: { authorization: `Bearer ${tokens.access_token}` },
    });
    const meBody = await json(me);
    expect(meBody.login).toBe("st.se241.01");
    // Regression: these were once "demo-<login>" strings, not real UUIDs.
    expect(meBody.id).toMatch(UUID_RE);
    expect(meBody.session_id).toMatch(UUID_RE);
    expect(meBody.university_id).toMatch(UUID_RE);
    expect(meBody.id).not.toBe(meBody.session_id);

    await post("/auth/logout", {}, tokens.access_token);
    const after = await demoFetch("https://zofu.demo/auth/me", {
      method: "GET",
      headers: { authorization: `Bearer ${tokens.access_token}` },
    });
    expect(after.status).toBe(401);
  });
});
