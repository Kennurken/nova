import { beforeEach, describe, expect, it, vi } from "vitest";
import { currentCode } from "./totp";

async function post(path: string, body: unknown, token?: string): Promise<Response> {
  const { demoFetch } = await import("./mockApi");
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (token) headers["authorization"] = `Bearer ${token}`;
  return demoFetch(`https://nova.demo${path}`, {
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
  full_name?: string | null;
  university?: { id: string; slug: string; name: string } | null;
  curator_name?: string | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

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
  return demoFetch(`https://nova.demo${path}`, { method: "GET", headers });
}

async function put(path: string, body: unknown, token: string): Promise<Response> {
  const { demoFetch } = await import("./mockApi");
  return demoFetch(`https://nova.demo${path}`, {
    method: "PUT",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
}

async function send(method: string, path: string, token: string, body?: unknown) {
  const { demoFetch } = await import("./mockApi");
  const response = await demoFetch(`https://nova.demo${path}`, {
    method,
    headers: { authorization: `Bearer ${token}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, body: (text ? JSON.parse(text) : null) as never };
}

/** Signs a demo account all the way in (TOTP included when the role needs it) and returns its access token. */
async function signIn(login: string): Promise<string> {
  const step1 = await json(
    await post("/auth/login", { university: "demo", login, password: "demo-password-2026" }),
  );
  if (step1.status === "ok") return required(step1.tokens, "tokens").access_token;
  const { secretFor } = await import("./accounts");
  const code = await currentCode(secretFor(login));
  const step2 = await json(
    await post("/auth/login/totp", { challenge_token: step1.challenge_token, code }),
  );
  return required(step2.tokens, "tokens").access_token;
}

// Every test starts from fresh modules, so each first request re-seeds ~4.7k chained
// grades (SHA-256 per event). That is about 0.1 s here but over 5 s on a CI runner.
vi.setConfig({ testTimeout: 30_000 });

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
    const me = await demoFetch("https://nova.demo/auth/me", {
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
    // Same shape as the API: the name from the import and the university (DEMO-P1).
    expect(typeof meBody.full_name).toBe("string");
    expect(meBody.full_name).not.toBe("");
    const university = required(meBody.university, "university");
    expect(university.slug).toBe("demo");
    expect(university.id).toBe(meBody.university_id);

    await post("/auth/logout", {}, tokens.access_token);
    const after = await demoFetch("https://nova.demo/auth/me", {
      method: "GET",
      headers: { authorization: `Bearer ${tokens.access_token}` },
    });
    expect(after.status).toBe(401);
  });
});

describe("demoFetch over the whole demo university", () => {
  async function fixture() {
    const u = await import("./university");
    const se1 = required(u.groupByCode("SE-24-1"), "SE-24-1");
    const se2 = required(u.groupByCode("SE-24-2"), "SE-24-2");
    const lesson = required(
      u.LESSONS.find(
        (l) => l.group.id === se1.id && l.subject.code === "ALG" && l.lesson_type === "practice",
      ),
      "ALG practice of SE-24-1",
    );
    return { u, se1, se2, lesson };
  }

  it("serves the seed-demo university: 8 groups, 18 subjects, two terms of lessons, two buildings", async () => {
    const token = await signIn("demo.admin");
    const groups = (await json(await get("/structure/groups", token))) as unknown as unknown[];
    const subjects = (await json(await get("/structure/subjects", token))) as unknown as unknown[];
    const lessons = (await json(await get("/structure/lessons", token))) as unknown as unknown[];
    const rooms = (await json(await get("/structure/rooms", token))) as unknown as {
      name: string;
    }[];
    const buildings = (await json(
      await get("/structure/buildings", token),
    )) as unknown as unknown[];
    const { u } = await fixture();
    expect(groups).toHaveLength(8);
    expect(subjects).toHaveLength(18);
    expect(lessons).toHaveLength(u.LESSONS.length);
    expect(new Set(u.LESSONS.map((l) => l.term.id)).size).toBe(2);
    expect(rooms.map((r) => r.name)).toEqual(
      expect.arrayContaining(["101", "204", "306", "L1", "L6"]),
    );
    expect(buildings).toHaveLength(2);
  });

  it("gives the education week of a date", async () => {
    const token = await signIn("t.abenov");
    const terms = (await json(await get("/structure/terms?date=2026-11-12", token))) as unknown as {
      code: string;
      week: { number: number; parity: string } | null;
    }[];
    expect(terms.map((t) => t.code)).toEqual(["2026-SPRING", "2026-FALL"]);
    expect(terms[0]?.week).toBeNull();
    expect(terms[1]?.week).toEqual({ number: 11, parity: "odd" });
  });

  it("shows a teacher only the lessons they teach", async () => {
    const token = await signIn("t.abenov");
    const { u } = await fixture();
    const me = u.personId("t.abenov");
    const lessons = (await json(await get("/structure/lessons", token))) as unknown as {
      teacher: { id: string };
    }[];
    expect(lessons.length).toBeGreaterThan(0);
    for (const lesson of lessons) expect(lesson.teacher.id).toBe(me);
  });

  it("shows a student only their group and their own grades", async () => {
    const token = await signIn("st.se241.01");
    const { u, se1 } = await fixture();
    const groups = (await json(await get("/structure/groups", token))) as unknown as {
      id: string;
    }[];
    expect(groups.map((g) => g.id)).toEqual([se1.id]);
    const grades = (await json(await get("/grades", token))) as unknown as {
      student_id: string;
    }[];
    expect(grades.length).toBeGreaterThan(0);
    for (const g of grades) expect(g.student_id).toBe(u.personId("st.se241.01"));
  });

  it("tells a student where they study, and refuses staff like the API", async () => {
    const token = await signIn("st.se241.01");
    const place = (await json(await get("/students/me", token))) as Record<string, unknown>;
    expect(place).toMatchObject({
      group_code: "SE-24-1",
      department: { code: "SE", name: "Кафедра программной инженерии" },
      faculty: { code: "IT", name: "Факультет информационных технологий" },
      curator_name: "Касымова Сауле Нурлановна",
    });
    expect((await get("/students/me", await signIn("c.kassymova"))).status).toBe(403);
  });

  it("counts the course like the API: from the September of admission", async () => {
    const { courseOn } = await import("./university");
    expect(courseOn(2025, "2026-12-21")).toBe(2);
    expect(courseOn(2025, "2026-08-31")).toBe(1);
    expect(courseOn(2026, "2026-08-31")).toBeNull();
    expect(courseOn(2019, "2026-12-21")).toBeNull();
  });

  it("lets the curator search students of their groups, and nobody else's", async () => {
    const curator = await signIn("c.kassymova");
    const found = (await json(await get("/students?q=ахмет", curator))) as unknown as {
      login: string;
    }[];
    expect(found.length).toBeGreaterThan(0);
    const card = await get(`/students/${(found[0] as unknown as { id: string }).id}`, curator);
    expect((await json(card)).curator_name).toBe("Касымова Сауле Нурлановна");

    const teacher = await signIn("t.abenov");
    expect(await json(await get("/students?q=ахмет", teacher))).toEqual([]);
  });

  it("a teacher sets and corrects a class grade; the history has two linked events", async () => {
    const { u, se1, lesson } = await fixture();
    await u.ready;
    const { classDays } = await import("./gradeRules");
    const term = required(
      u.TERMS.find((t) => t.id === lesson.term.id),
      "term",
    );
    // A class the seed left ungraded for this student (about one in four), before
    // `grades_until` so the pick does not depend on today's date.
    const days = classDays(
      { graded_share: 75, graded_types: ["practice", "lab"], midterm1_week: 8, midterm2_week: 15 },
      lesson,
      term.starts_on,
      term.ends_on,
      u.GRADES_UNTIL,
    );
    const taken = new Set(
      u.listGrades({ group_id: se1.id }).map((g) => `${g.student_id}|${g.lesson_id}|${g.held_on}`),
    );
    const pick = required(
      u.STUDENTS.filter((s) => s.group_id === se1.id)
        .flatMap((s) => days.map((day) => ({ s, day })))
        .find(({ s, day }) => !taken.has(`${s.id}|${lesson.id}|${day}`)),
      "an ungraded class",
    );
    const student = pick.s;
    const heldOn = pick.day;
    const token = await signIn(
      required(
        u.STAFF.find((s) => s.id === lesson.teacher.id),
        "teacher",
      ).login,
    );
    const path = `/grades/${student.id}/lessons/${lesson.id}`;
    await put(path, { held_on: heldOn, points: 70 }, token);
    const saved = (await json(
      await put(path, { held_on: heldOn, points: 85 }, token),
    )) as unknown as { id: string; points: number };
    expect(saved.points).toBe(85);

    const admin = await signIn("demo.admin");
    const history = (await json(await get(`/grades/${saved.id}/history`, admin))) as unknown as {
      events: { new_points: number; old_points: number | null; prev_hash: string; hash: string }[];
      intact: boolean;
    };
    expect(history.intact).toBe(true);
    const [first, second] = history.events;
    expect(first).toMatchObject({ old_points: null, new_points: 70 });
    expect(second).toMatchObject({ old_points: 70, new_points: 85 });
    expect(second?.prev_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(first?.hash).toMatch(/^[0-9a-f]{64}$/);

    const teacherView = (await json(
      await get(`/grades/${saved.id}/history`, token),
    )) as unknown as {
      events: { hash: string | null }[];
    };
    expect(teacherView.events[0]?.hash).toBeNull();

    const chain = (await json(await get("/grades/chain", admin))) as unknown as { ok: boolean };
    expect(chain.ok).toBe(true);
  });

  it("DF11: honestly answers no mass-correction bursts in the demo, to the rectorate and admin only", async () => {
    const admin = await signIn("demo.admin");
    const anomalies = await send("GET", "/grades/anomalies", admin);
    expect(anomalies.status).toBe(200);
    expect(anomalies.body).toEqual([]);

    const teacher = await signIn("t.abenov");
    const forbidden = await send("GET", "/grades/anomalies", teacher);
    expect(forbidden.status).toBe(403);
  });

  it("refuses a grade from a teacher who doesn't teach the class", async () => {
    const { u, se1, lesson } = await fixture();
    const other = required(
      u.STAFF.find((s) => s.role === "teacher" && s.id !== lesson.teacher.id),
      "another teacher",
    );
    const student = required(
      u.STUDENTS.find((s) => s.group_id === se1.id),
      "a student",
    );
    const token = await signIn(other.login);
    const res = await put(
      `/grades/${student.id}/lessons/${lesson.id}`,
      { held_on: "2026-12-01", points: 50 },
      token,
    );
    expect(res.status).toBe(403);
  });

  it("requires a reason from a university admin", async () => {
    const { u, se1, lesson } = await fixture();
    const student = required(
      u.STUDENTS.filter((s) => s.group_id === se1.id)[1],
      "a second student",
    );
    const token = await signIn("demo.admin");
    const path = `/grades/${student.id}/lessons/${lesson.id}`;
    const noReason = await put(path, { held_on: "2026-12-01", points: 60 }, token);
    expect(noReason.status).toBe(422);
    expect((await json(noReason)).code).toBe("reason_required");
    const ok = await put(
      path,
      { held_on: "2026-12-01", points: 60, reason: "итоговая правка" },
      token,
    );
    expect(ok.status).toBe(200);
  });

  it("refuses a student's attempt to write a grade", async () => {
    const { u, se1, lesson } = await fixture();
    const student = required(
      u.STUDENTS.find((s) => s.group_id === se1.id),
      "a student",
    );
    const token = await signIn("st.se241.01");
    const res = await put(
      `/grades/${student.id}/lessons/${lesson.id}`,
      { held_on: "2026-11-24", points: 100 },
      token,
    );
    expect(res.status).toBe(403);
  });

  it("404s a group the person may not see", async () => {
    const { se2 } = await fixture();
    const token = await signIn("st.se241.01");
    expect((await get(`/structure/groups/${se2.id}/members`, token)).status).toBe(404);
  });

  it("answers in the interface language: kk subjects, en subjects and Latin names", async () => {
    const { demoFetch } = await import("./mockApi");
    const token = await signIn("c.kassymova");
    const ask = async (path: string, lang: string) =>
      (await demoFetch(`https://nova.demo${path}`, {
        headers: { authorization: `Bearer ${token}`, "Accept-Language": lang },
      }).then((r) => r.json())) as unknown;

    const subjects = (lang: string) =>
      ask("/structure/subjects", lang).then((list) =>
        (list as { name: string }[]).map((s) => s.name),
      );
    expect(await subjects("kk")).toContain("Деректер қорлары");
    expect(await subjects("en")).toContain("Databases");
    expect(await subjects("ru")).toContain("Базы данных");

    const me = (await ask("/auth/me", "en")) as MockBody;
    expect(me.full_name).toBe("Kasymova Saule Nurlanovna");

    const found = (await ask("/students?q=akhm", "en")) as { full_name: string }[];
    expect(found.length).toBeGreaterThan(0);
    for (const s of found) expect(s.full_name.toLowerCase()).toContain("akhm");
    const names = found.map((s) => s.full_name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "en")));
  });
});

describe("demoFetch floor plans (FE8, U5)", () => {
  interface Plan {
    floor: number;
    width: number;
    height: number;
    revision: number;
    shapes: { id: string; kind: string; room_id: string | null }[];
  }

  async function mainBuilding(token: string) {
    const buildings = (await json(await get("/structure/buildings", token))) as unknown as {
      id: string;
      name: string;
    }[];
    return required(
      buildings.find((b) => b.name === "Главный корпус"),
      "the main building",
    ).id;
  }

  it("serves every floor of a building, the ground floor with a lecture hall", async () => {
    const token = await signIn("st.se241.01");
    const building = await mainBuilding(token);
    const plans = (await json(
      await get(`/structure/floor-plans?building_id=${building}`, token),
    )) as unknown as Plan[];
    expect(plans.map((p) => p.floor)).toEqual([1, 2, 3]);
    const ground = required(plans[0], "floor 1");
    expect(ground.shapes.some((s) => s.kind === "hall" && s.room_id)).toBe(true);
    expect(ground.shapes.filter((s) => s.room_id).length).toBe(6);
  });

  it("lets only the admin save, bumps the revision and refuses a stale one", async () => {
    const admin = await signIn("demo.admin");
    const building = await mainBuilding(admin);
    const [plan] = (await json(
      await get(`/structure/floor-plans?building_id=${building}`, admin),
    )) as unknown as Plan[];
    const body = { ...required(plan, "floor 1"), shapes: plan?.shapes.slice(1) ?? [] };

    const student = await signIn("st.se241.01");
    expect((await put(`/structure/floor-plans/${building}/1`, body, student)).status).toBe(403);

    const saved = (await json(
      await put(`/structure/floor-plans/${building}/1`, body, admin),
    )) as unknown as Plan;
    expect(saved.revision).toBe(body.revision + 1);
    expect(saved.shapes).toHaveLength(body.shapes.length);

    const stale = await put(`/structure/floor-plans/${building}/1`, body, admin);
    expect(stale.status).toBe(409);
  });

  it("refuses a shape outside the sheet and a room placed twice", async () => {
    const admin = await signIn("demo.admin");
    const building = await mainBuilding(admin);
    const plans = (await json(
      await get(`/structure/floor-plans?building_id=${building}`, admin),
    )) as unknown as Plan[];
    const ground = required(plans[0], "floor 1");
    const outside = {
      ...ground,
      shapes: [
        {
          id: "x",
          kind: "wc",
          x: 0,
          y: 0,
          w: ground.width + 10,
          h: 10,
          room_id: null,
          label: null,
        },
      ],
    };
    expect((await put(`/structure/floor-plans/${building}/1`, outside, admin)).status).toBe(422);
    const roomOfFloor2 = required(
      plans[1]?.shapes.find((s) => s.room_id)?.room_id,
      "a room on floor 2",
    );
    const twice = {
      ...ground,
      shapes: [
        { id: "y", kind: "room", x: 0, y: 0, w: 10, h: 10, room_id: roomOfFloor2, label: null },
      ],
    };
    expect((await put(`/structure/floor-plans/${building}/1`, twice, admin)).status).toBe(422);
  });
});

describe("demoFetch buildings (add, rename, delete)", () => {
  interface Building {
    id: string;
    name: string;
    maps_url: string | null;
  }

  it("lets the admin add, rename and delete a building; a seeded one with rooms refuses", async () => {
    const admin = await signIn("demo.admin");
    const created = await send("POST", "/structure/buildings", admin, { name: "New Wing" });
    expect(created.status).toBe(200);
    const building = created.body as Building;
    expect(building.name).toBe("New Wing");

    const listed = (await json(await get("/structure/buildings", admin))) as unknown as Building[];
    expect(listed.some((b) => b.id === building.id && b.name === "New Wing")).toBe(true);

    const dup = await send("POST", "/structure/buildings", admin, { name: "New Wing" });
    expect(dup.status).toBe(409);

    const renamed = await send("PATCH", `/structure/buildings/${building.id}`, admin, {
      name: "Renamed Wing",
    });
    expect(renamed.status).toBe(200);
    expect((renamed.body as Building).name).toBe("Renamed Wing");

    const removed = await send("DELETE", `/structure/buildings/${building.id}`, admin);
    expect(removed.status).toBe(204);
    const listedAfter = (await json(
      await get("/structure/buildings", admin),
    )) as unknown as Building[];
    expect(listedAfter.some((b) => b.id === building.id)).toBe(false);

    const main = required(
      listedAfter.find((b) => b.name === "Главный корпус"),
      "the main building",
    );
    const occupied = await send("DELETE", `/structure/buildings/${main.id}`, admin);
    expect(occupied.status).toBe(409);
    expect(occupied.body).toMatchObject({ code: "building_has_rooms" });
  });

  it("refuses a non-admin, and a plan can be drawn for a building added this session", async () => {
    const admin = await signIn("demo.admin");
    const created = await send("POST", "/structure/buildings", admin, { name: "Annex" });
    const building = (created.body as Building).id;

    const student = await signIn("st.se241.01");
    const forbidden = await send("PATCH", `/structure/buildings/${building}`, student, {
      name: "X",
    });
    expect(forbidden.status).toBe(403);

    const plan = { width: 200, height: 100, shapes: [], revision: 0 };
    expect((await put(`/structure/floor-plans/${building}/1`, plan, admin)).status).toBe(200);
  });
});

describe("demoFetch rooms (create, delete)", () => {
  interface RoomRow {
    id: string;
    building_id: string;
    name: string;
    capacity: number | null;
  }

  it("creates and deletes a room, even a seeded one with lessons on it", async () => {
    const admin = await signIn("demo.admin");
    const buildings = (await json(await get("/structure/buildings", admin))) as unknown as {
      id: string;
      name: string;
    }[];
    const main = required(
      buildings.find((b) => b.name === "Главный корпус"),
      "the main building",
    );
    const created = await send("POST", "/structure/rooms", admin, {
      building_id: main.id,
      name: "999",
      capacity: 20,
    });
    expect(created.status).toBe(200);
    const room = created.body as RoomRow;
    const removed = await send("DELETE", `/structure/rooms/${room.id}`, admin);
    expect(removed.status).toBe(204);
    const listed = (await json(await get("/structure/rooms", admin))) as unknown as RoomRow[];
    expect(listed.some((r) => r.id === room.id)).toBe(false);

    // A seeded room with lessons on it: those keep their grades, so deleting it is not blocked.
    const seeded = required(
      listed.find((r) => r.name === "101"),
      "the seeded room 101",
    );
    const removedSeeded = await send("DELETE", `/structure/rooms/${seeded.id}`, admin);
    expect(removedSeeded.status).toBe(204);
    const listedAfter = (await json(await get("/structure/rooms", admin))) as unknown as RoomRow[];
    expect(listedAfter.some((r) => r.id === seeded.id)).toBe(false);

    const missing = await send("DELETE", "/structure/rooms/no-such-id", admin);
    expect(missing.status).toBe(404);
  });

  it("refuses a non-admin, and refuses a room with a booking, cancelled or not", async () => {
    const admin = await signIn("demo.admin");
    const student = await signIn("st.se241.01");
    const forbidden = await send("DELETE", "/structure/rooms/whatever", student);
    expect(forbidden.status).toBe(403);

    const date = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    const free = (await json(
      await get(`/bookings/free?date=${date}&slot=1&seats=1`, admin),
    )) as unknown as { room_id: string }[];
    const roomId = required(free[0], "a free room").room_id;
    const booked = await send("POST", "/bookings", admin, {
      room_id: roomId,
      date,
      slot: 1,
      purpose: "test",
    });
    expect(booked.status).toBe(200);
    const blocked = await send("DELETE", `/structure/rooms/${roomId}`, admin);
    expect(blocked.status).toBe(409);
    expect(blocked.body).toMatchObject({ code: "room_has_bookings" });

    const bookingId = (booked.body as { id: string }).id;
    expect((await send("DELETE", `/bookings/${bookingId}`, admin)).status).toBe(204);
    const stillBlocked = await send("DELETE", `/structure/rooms/${roomId}`, admin);
    expect(stillBlocked.status).toBe(409);
  });
});

describe("student profiles (DF5)", () => {
  interface Seen {
    student_id: string;
    group_code: string | null;
    about: string;
    contacts: Record<string, { value: string; public: boolean } | null>;
    photo: string | null;
  }

  it("shows a hidden contact to its owner only", async () => {
    const own = await send("GET", "/students/me/profile", await signIn("st.se241.01"));
    const mine: Seen = own.body;
    expect(mine.contacts["telegram"]).toEqual({ value: "nova_demo_student", public: false });

    for (const login of ["st.se241.02", "c.kassymova", "demo.admin"]) {
      const seen = await send("GET", `/students/${mine.student_id}/profile`, await signIn(login));
      expect(seen.status, login).toBe(200);
      const profile: Seen = seen.body;
      expect(profile.contacts["github"]?.value).toBe("octocat");
      expect(profile.contacts["telegram"]).toBeNull();
    }
  });

  it("hides profiles of other groups from students and lets only students edit", async () => {
    const { STUDENTS, GROUPS } = await import("./university");
    const other = required(
      STUDENTS.find((s) => GROUPS.find((g) => g.id === s.group_id)?.code === "SE-23-1"),
      "a student of another group",
    );
    const token = await signIn("st.se241.01");
    expect((await send("GET", `/students/${other.id}/profile`, token)).status).toBe(404);
    const teacher = await signIn("t.abenov");
    expect((await send("PUT", "/students/me/profile", teacher, {})).status).toBe(403);
  });

  it("stores what the API would store and refuses what it would refuse", async () => {
    const token = await signIn("st.se241.02");
    const saved = await send("PUT", "/students/me/profile", token, {
      about: " Привет ",
      contacts: { whatsapp: { value: "8 700 123 45 67", public: true } },
      projects: [{ title: "Бот", url: "example.com" }],
    });
    expect(saved.body).toMatchObject({
      about: "Привет",
      contacts: { whatsapp: { value: "77001234567", public: true }, github: null },
      projects: [{ title: "Бот", about: "", url: "https://example.com" }],
    });
    for (const bad of [
      { contacts: { github: { value: "javascript:alert(1)" } } },
      { projects: [{ title: "" }] },
      { projects: Array(7).fill({ title: "x" }) },
      { about: "x".repeat(501) },
    ]) {
      expect((await send("PUT", "/students/me/profile", token, bad)).status).toBe(422);
    }
    const photo = "data:image/jpeg;base64,/9j/";
    expect((await send("PUT", "/students/me/photo", token, { photo })).status).toBe(200);
    expect((await send("DELETE", "/students/me/photo", token)).status).toBe(204);
    const svg = { photo: "data:image/svg+xml;base64,PHN2Zz4=" };
    expect((await send("PUT", "/students/me/photo", token, svg)).status).toBe(422);
  });
});

interface ShopSeen {
  earned: number;
  spent: number;
  balance: number;
  items: { id: string; kind: string; price: number; owned: boolean }[];
  equipped: { theme: string | null; frame: string | null; portfolio: string | null };
}

describe("shop (DF7)", () => {
  it("answers only students and group leaders, their own shop", async () => {
    const teacher = await signIn("t.abenov");
    expect((await send("GET", "/shop", teacher)).status).toBe(403);
    const student = await signIn("st.se241.01");
    expect((await send("GET", "/shop", student)).status).toBe(200);
  });

  it("counts earned points from the student's own class grades, same as the API's rule", async () => {
    const token = await signIn("st.se241.01");
    const me = await send("GET", "/students/me/profile", token);
    const studentId = (me.body as { student_id: string }).student_id;
    const { earnedFor } = await import("./shop");
    const shop = (await send("GET", "/shop", token)).body as ShopSeen;
    expect(shop.earned).toBe(earnedFor(studentId));
    expect(shop.spent).toBe(0);
    expect(shop.balance).toBe(shop.earned);
    expect(shop.items).toHaveLength(12);
    expect(shop.items.every((item) => !item.owned)).toBe(true);
  });

  it("buys, refuses a second purchase and an unknown item, then wears and takes off", async () => {
    const token = await signIn("st.se241.02");
    const bought = (await send("POST", "/shop/purchases", token, { item_id: "theme.midnight" }))
      .body as ShopSeen;
    expect(bought.spent).toBe(10);
    expect(bought.items.find((i) => i.id === "theme.midnight")?.owned).toBe(true);

    const again = await send("POST", "/shop/purchases", token, { item_id: "theme.midnight" });
    expect(again.status).toBe(409);
    expect((again.body as { code: string }).code).toBe("already_owned");

    const unknown = await send("POST", "/shop/purchases", token, { item_id: "theme.nope" });
    expect(unknown.status).toBe(422);
    expect((unknown.body as { code: string }).code).toBe("item_unknown");

    const wrongKind = await send("PUT", "/shop/equipped", token, {
      kind: "frame",
      item_id: "theme.midnight",
    });
    expect(wrongKind.status).toBe(422);
    expect((wrongKind.body as { code: string }).code).toBe("wrong_kind");

    const notOwned = await send("PUT", "/shop/equipped", token, {
      kind: "frame",
      item_id: "frame.gold",
    });
    expect(notOwned.status).toBe(409);
    expect((notOwned.body as { code: string }).code).toBe("not_owned");

    const equipped = (
      await send("PUT", "/shop/equipped", token, { kind: "theme", item_id: "theme.midnight" })
    ).body as ShopSeen;
    expect(equipped.equipped.theme).toBe("theme.midnight");

    const unequipped = (
      await send("PUT", "/shop/equipped", token, { kind: "theme", item_id: null })
    ).body as ShopSeen;
    expect(unequipped.equipped.theme).toBeNull();
  });

  it("shows what a student wears on the profile to anyone who may see it, not only them", async () => {
    const token = await signIn("st.se241.01");
    await send("POST", "/shop/purchases", token, { item_id: "frame.simple" });
    await send("PUT", "/shop/equipped", token, { kind: "frame", item_id: "frame.simple" });
    const own = await send("GET", "/students/me/profile", token);
    const studentId = (own.body as { student_id: string }).student_id;
    expect((own.body as { cosmetics: { frame: string | null } }).cosmetics.frame).toBe(
      "frame.simple",
    );
    const seen = await send("GET", `/students/${studentId}/profile`, await signIn("demo.admin"));
    expect((seen.body as { cosmetics: { frame: string | null } }).cosmetics.frame).toBe(
      "frame.simple",
    );
  });
});

describe("rating (DF6)", () => {
  interface Row {
    student_id: string;
    full_name: string | null;
    place: number | null;
    average: number | null;
    podium: boolean;
    attention: boolean;
    hidden: boolean;
  }

  async function setup() {
    const { GROUPS, TERMS, personId } = await import("./university");
    const id = (code: string) =>
      required(
        GROUPS.find((g) => g.code === code),
        code,
      ).id;
    const term = required(
      TERMS.find((t) => t.code === "2026-FALL"),
      "the term",
    ).id;
    const rating = async (login: string, code: string) => {
      const token = await signIn(login);
      return send("GET", `/ratings/groups/${id(code)}?term_id=${term}`, token);
    };
    return { term, rating, personId };
  }

  it("gives the staff every place, equal averages sharing one", async () => {
    const { rating } = await setup();
    const body: { entries: Row[] } = (await rating("c.kassymova", "SE-24-1")).body;
    const rows = body.entries;
    expect(rows).toHaveLength(25);
    expect(rows.every((row) => !row.hidden && row.place !== null)).toBe(true);
    rows.forEach((row) => {
      const better = rows.filter((other) => (other.average ?? 0) > (row.average ?? 0)).length;
      expect(row.place).toBe(better + 1);
      expect(row.attention).toBe((row.average ?? 0) < 50);
    });
  });

  it("gives a classmate the podium and their own row, nothing about the rest", async () => {
    const { rating, personId } = await setup();
    const body: { entries: Row[] } = (await rating("st.se241.01", "SE-24-1")).body;
    const rows = body.entries;
    const me = personId("st.se241.01");
    const shown = rows.filter((row) => !row.hidden);
    expect(shown.every((row) => row.podium || row.student_id === me)).toBe(true);
    expect(shown.some((row) => row.student_id === me)).toBe(true);
    for (const row of rows.filter((r) => r.hidden)) {
      expect([row.place, row.average, row.podium, row.attention]).toEqual([
        null,
        null,
        false,
        false,
      ]);
    }
    expect((await rating("st.se241.01", "SE-23-1")).status).toBe(404);
  });

  it("names the department's best to those who work with it and opens the profile", async () => {
    const { term } = await setup();
    const path = `/ratings/departments?term_id=${term}`;
    const teacher = await signIn("t.kim");
    const best: { department: { code: string }; student_id: string }[] = (
      await send("GET", path, teacher)
    ).body;
    expect(best.map((row) => row.department.code)).toEqual(["SE"]);
    const top = required(best[0], "the best student").student_id;
    expect((await send("GET", `/students/${top}/profile`, teacher)).status).toBe(200);
    for (const login of ["st.se241.01", "c.kassymova"]) {
      expect((await send("GET", path, await signIn(login))).status, login).toBe(403);
    }
  });
});

describe("forecast (DF9)", () => {
  async function pick() {
    const u = await import("./university");
    const group = required(u.groupByCode("SE-24-1"), "SE-24-1");
    const lesson = required(
      u.LESSONS.find(
        (l) => l.group.id === group.id && l.subject.code === "ALG" && l.lesson_type === "practice",
      ),
      "ALG practice of SE-24-1",
    );
    const student = required(
      u.STUDENTS.find((s) => s.group_id === group.id),
      "a student of SE-24-1",
    );
    const term = required(
      u.TERMS.find((t) => t.code === "2026-FALL"),
      "the fall term",
    );
    const teacher = required(
      u.STAFF.find((s) => s.id === lesson.teacher.id),
      "the ALG teacher",
    );
    return { group, lesson, student, term, teacher };
  }

  it("gives the same admission, needed exam scores and scale the API would", async () => {
    const { lesson, student, term, teacher } = await pick();
    const teacherToken = await signIn(teacher.login);
    const subjectPath = (kind: string) =>
      `/grades/${student.id}/subjects/${lesson.subject.id}/${kind}`;
    await send("PUT", subjectPath("midterm1"), teacherToken, { term_id: term.id, points: 70 });
    await send("PUT", subjectPath("midterm2"), teacherToken, { term_id: term.id, points: 80 });

    const token = await signIn(student.login);
    const res = await send("GET", `/students/me/forecast?term_id=${term.id}`, token);
    expect(res.status).toBe(200);
    const body: {
      scale: { pass_mark: number; admission_weight: number; exam_weight: number };
      subjects: {
        subject_id: string;
        admission: number | null;
        admitted: boolean;
        exam: number | null;
        final: number | null;
        letter: string | null;
        needed: { letter: string; exam: number | null }[];
      }[];
    } = res.body;
    expect(body.scale).toMatchObject({ pass_mark: 50, admission_weight: 0.6, exam_weight: 0.4 });
    const alg = required(
      body.subjects.find((s) => s.subject_id === lesson.subject.id),
      "the ALG forecast",
    );
    expect(alg.admission).toBe(75);
    expect(alg.admitted).toBe(true);
    expect(alg.exam).toBeNull();
    expect(alg.final).toBeNull();
    expect(alg.letter).toBeNull();
    const need = (letter: string) => alg.needed.find((n) => n.letter === letter)?.exam ?? null;
    expect(need("D")).toBe(50);
    expect(need("C")).toBe(50);
    expect(need("B+")).toBe(100);
    expect(need("A")).toBeNull();
  });

  it("closes once the exam is set, and refuses everyone but the student", async () => {
    const { lesson, student, term, teacher } = await pick();
    const teacherToken = await signIn(teacher.login);
    await send("PUT", `/grades/${student.id}/subjects/${lesson.subject.id}/exam`, teacherToken, {
      term_id: term.id,
      points: 90,
    });
    const token = await signIn(student.login);
    const res = await send("GET", `/students/me/forecast?term_id=${term.id}`, token);
    const body: {
      subjects: {
        subject_id: string;
        exam: number | null;
        final: number | null;
        letter: string | null;
      }[];
    } = res.body;
    const alg = required(
      body.subjects.find((s) => s.subject_id === lesson.subject.id),
      "the ALG forecast",
    );
    expect(alg.exam).toBe(90);

    for (const login of [teacher.login, "c.kassymova", "demo.admin"]) {
      const forbidden = await send(
        "GET",
        `/students/me/forecast?term_id=${term.id}`,
        await signIn(login),
      );
      expect(forbidden.status, login).toBe(403);
    }
  });
});

describe("signals (DF9)", () => {
  it("the curator and the group's teachers see it, a student does not", async () => {
    const u = await import("./university");
    const group = required(u.groupByCode("SE-24-1"), "SE-24-1");
    const term = required(
      u.TERMS.find((t) => t.code === "2026-FALL"),
      "the fall term",
    );
    const lesson = required(
      u.LESSONS.find((l) => l.group.id === group.id),
      "a lesson of SE-24-1",
    );
    const teacher = required(
      u.STAFF.find((s) => s.id === lesson.teacher.id),
      "its teacher",
    );
    const path = `/ratings/groups/${group.id}/signals?term_id=${term.id}`;

    for (const login of ["c.kassymova", teacher.login]) {
      const res = await send("GET", path, await signIn(login));
      expect(res.status, login).toBe(200);
      const body: {
        group_id: string;
        recent_days: number;
        min_grades: number;
        drop_at_least: number;
        entries: unknown[];
      } = res.body;
      expect(body).toMatchObject({
        group_id: group.id,
        recent_days: 28,
        min_grades: 3,
        drop_at_least: 10,
      });
      expect(Array.isArray(body.entries)).toBe(true);
    }

    const student = required(
      u.STUDENTS.find((s) => s.group_id === group.id),
      "a student of SE-24-1",
    );
    expect((await send("GET", path, await signIn(student.login))).status).toBe(403);
    // A curator of a different group cannot reach this one's signals either.
    const otherCurator = required(
      u.GROUPS.find((g) => g.code === "SE-23-1"),
      "SE-23-1",
    ).curator;
    expect(otherCurator).not.toBeNull();
    const otherCuratorStaff = required(
      u.STAFF.find((s) => s.id === otherCurator?.id),
      "the other curator",
    );
    expect((await send("GET", path, await signIn(otherCuratorStaff.login))).status).toBe(404);
  });
});
