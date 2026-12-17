import { describe, expect, it, vi } from "vitest";
import { createGradesApi } from "./grades.js";
import { createApiClient } from "./index.js";

function setup(body: unknown = {}) {
  const fetchMock = vi.fn<typeof fetch>(
    async () =>
      new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } }),
  );
  const grades = createGradesApi(
    createApiClient({ baseUrl: "https://api.test", fetch: fetchMock }),
  );
  const lastCall = () => {
    const call = fetchMock.mock.calls.at(-1);
    if (!call) throw new Error("fetch was not called");
    const init = call[1] ?? {};
    return {
      url: String(call[0]),
      method: init.method,
      body: init.body === undefined ? undefined : (JSON.parse(String(init.body)) as unknown),
    };
  };
  return { grades, lastCall };
}

describe("createGradesApi", () => {
  it("lists grades filtered by scope", async () => {
    const { grades, lastCall } = setup([]);
    await grades.list({ group_id: "g1", subject_id: "s1" });
    expect(lastCall()).toMatchObject({
      url: "https://api.test/grades?group_id=g1&subject_id=s1",
      method: "GET",
    });
  });

  it("sets a class grade", async () => {
    const { grades, lastCall } = setup();
    await grades.setClassGrade("student1", "lesson1", { held_on: "2026-11-12", points: 85 });
    expect(lastCall()).toEqual({
      url: "https://api.test/grades/student1/lessons/lesson1",
      method: "PUT",
      body: { held_on: "2026-11-12", points: 85 },
    });
  });

  it("sets a milestone grade with a reason", async () => {
    const { grades, lastCall } = setup();
    await grades.setMilestoneGrade("student1", "subject1", "midterm1", {
      term_id: "term1",
      points: 70,
      reason: "correction",
    });
    expect(lastCall()).toEqual({
      url: "https://api.test/grades/student1/subjects/subject1/midterm1",
      method: "PUT",
      body: { term_id: "term1", points: 70, reason: "correction" },
    });
  });

  it("reads a grade's history and the whole chain", async () => {
    const { grades, lastCall } = setup();
    await grades.history("grade1");
    expect(lastCall()).toMatchObject({
      url: "https://api.test/grades/grade1/history",
      method: "GET",
    });
    await grades.verifyChain();
    expect(lastCall()).toMatchObject({ url: "https://api.test/grades/chain", method: "GET" });
  });

  it("runs the forgery drill and reads mass corrections (DF11)", async () => {
    const { grades, lastCall } = setup();
    await grades.chainDrill({ seq: 7, attack: "event_rehash", points: 95 });
    expect(lastCall()).toMatchObject({
      url: "https://api.test/grades/chain/drill",
      method: "POST",
      body: { seq: 7, attack: "event_rehash", points: 95 },
    });
    await grades.anomalies(7);
    expect(lastCall()).toMatchObject({
      url: "https://api.test/grades/anomalies?days=7",
      method: "GET",
    });
    await grades.anomalies();
    expect(lastCall()).toMatchObject({ url: "https://api.test/grades/anomalies", method: "GET" });
  });
});
