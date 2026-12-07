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

async function get(path: string, token?: string): Promise<Response> {
  const { demoFetch } = await import("./mockApi");
  const headers: Record<string, string> = {};
  if (token) headers["authorization"] = `Bearer ${token}`;
  return demoFetch(`https://zofu.demo${path}`, { method: "GET", headers });
}

async function put(path: string, body: unknown, token: string): Promise<Response> {
  const { demoFetch } = await import("./mockApi");
  return demoFetch(`https://zofu.demo${path}`, {
    method: "PUT",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
}

/** Signs a demo account all the way in (TOTP included when the role needs it) and returns its access token. */
async function signIn(login: string): Promise<string> {
  const step1 = await json(
    await post("/auth/login", { university: "demo", login, password: "demo-password-2026" }),
  );
  if (step1.status === "ok") return required(step1.tokens, "tokens").access_token;
  const { findAccount } = await import("./accounts");
  const account = required(findAccount(login), `${login} fixture`);
  const code = await currentCode(required(account.totpSecret, `${login} totpSecret`));
  const step2 = await json(
    await post("/auth/login/totp", { challenge_token: step1.challenge_token, code }),
  );
  return required(step2.tokens, "tokens").access_token;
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

describe("demoFetch /structure/* and /grades/* (DEMO-U3)", () => {
  it("lists the one seeded group, subject, term and lesson", async () => {
    const token = await signIn("t.abenov");
    const groups = await json(await get("/structure/groups", token));
    const subjects = await json(await get("/structure/subjects", token));
    const terms = await json(await get("/structure/terms?date=2026-11-12", token));
    const lessons = await json(await get("/structure/lessons", token));

    expect((groups as unknown as { code: string }[])[0]?.code).toBe("SE-24-1");
    expect((subjects as unknown as { code: string }[])[0]?.code).toBe("ALG");
    const term = (terms as unknown as { week: { number: number; parity: string } | null }[])[0];
    expect(term?.week).toEqual({ number: 11, parity: "odd" });
    expect((lessons as unknown as { lesson_type: string }[])[0]?.lesson_type).toBe("practice");
  });

  it("filters lessons out when a query param doesn't match the fixture", async () => {
    const token = await signIn("t.abenov");
    const res = await get(
      "/structure/lessons?subject_id=00000000-0000-4000-8000-000000000000",
      token,
    );
    expect(await json(res)).toEqual([]);
  });

  it("lists a group's members and the grades already on the books", async () => {
    const token = await signIn("t.abenov");
    const { GROUP, SUBJECT, TERM } = await import("./structureFixtures");
    const members = (await json(
      await get(`/structure/groups/${GROUP.id}/members`, token),
    )) as unknown as {
      login: string;
    }[];
    expect(members.map((m) => m.login).sort()).toEqual(["st.se241.01", "st.se241.02"]);

    const grades = await get(
      `/grades?group_id=${GROUP.id}&subject_id=${SUBJECT.id}&term_id=${TERM.id}`,
      token,
    );
    expect(((await json(grades)) as unknown as unknown[]).length).toBeGreaterThan(0);
  });

  it("404s a group id that isn't the seeded one", async () => {
    const token = await signIn("t.abenov");
    const res = await get("/structure/groups/00000000-0000-4000-8000-000000000000/members", token);
    expect(res.status).toBe(404);
  });

  it("a teacher sets a new class grade and can read its history", async () => {
    const token = await signIn("t.abenov");
    const { GROUP, LESSON } = await import("./structureFixtures");
    const members = (await json(
      await get(`/structure/groups/${GROUP.id}/members`, token),
    )) as unknown as {
      id: string;
    }[];
    const student = required(members[0], "a seeded student");

    const saved = (await json(
      await put(
        `/grades/${student.id}/lessons/${LESSON.id}`,
        { held_on: "2026-11-24", points: 81 },
        token,
      ),
    )) as unknown as { id: string; points: number };
    expect(saved.points).toBe(81);

    const history = (await json(await get(`/grades/${saved.id}/history`, token))) as unknown as {
      events: { new_points: number }[];
      intact: boolean;
    };
    expect(history.intact).toBe(true);
    expect(history.events.at(-1)).toMatchObject({ new_points: 81 });
  });

  it("requires a reason from a university admin, even for a brand-new grade", async () => {
    const token = await signIn("demo.admin");
    const { GROUP, LESSON } = await import("./structureFixtures");
    const members = (await json(
      await get(`/structure/groups/${GROUP.id}/members`, token),
    )) as unknown as {
      id: string;
    }[];
    const student = required(members[1], "a second seeded student");

    const noReason = await put(
      `/grades/${student.id}/lessons/${LESSON.id}`,
      { held_on: "2026-11-24", points: 60 },
      token,
    );
    expect(noReason.status).toBe(422);
    expect((await json(noReason)).code).toBe("reason_required");

    const withReason = await put(
      `/grades/${student.id}/lessons/${LESSON.id}`,
      { held_on: "2026-11-24", points: 60, reason: "итоговая правка" },
      token,
    );
    expect(withReason.status).toBe(200);
  });

  it("refuses a student's attempt to write a grade", async () => {
    const token = await signIn("st.se241.01");
    const { GROUP, LESSON } = await import("./structureFixtures");
    const res = await put(
      `/grades/${GROUP.id}/lessons/${LESSON.id}`,
      { held_on: "2026-11-24", points: 100 },
      token,
    );
    expect(res.status).toBe(403);
  });
});
