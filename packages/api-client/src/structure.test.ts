import { describe, expect, it, vi } from "vitest";
import { createApiClient } from "./index.js";
import { createStructureApi } from "./structure.js";

function setup(body: unknown = {}) {
  const fetchMock = vi.fn<typeof fetch>(
    async () =>
      new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } }),
  );
  const structure = createStructureApi(
    createApiClient({ baseUrl: "https://api.test", fetch: fetchMock }),
  );
  const lastCall = () => {
    const call = fetchMock.mock.calls.at(-1);
    if (!call) throw new Error("fetch was not called");
    return { url: String(call[0]), method: (call[1] ?? {}).method };
  };
  const sentBody = (): unknown => {
    const raw = fetchMock.mock.calls.at(-1)?.[1]?.body;
    return typeof raw === "string" ? JSON.parse(raw) : raw;
  };
  return { structure, lastCall, sentBody };
}

describe("createStructureApi", () => {
  it("lists groups and their roster", async () => {
    const { structure, lastCall } = setup([]);
    await structure.listGroups({ department_id: "d1" });
    expect(lastCall()).toEqual({
      url: "https://api.test/structure/groups?department_id=d1",
      method: "GET",
    });
    await structure.listMembers("g1");
    expect(lastCall()).toEqual({
      url: "https://api.test/structure/groups/g1/members",
      method: "GET",
    });
  });

  it("lists subjects", async () => {
    const { structure, lastCall } = setup([]);
    await structure.listSubjects();
    expect(lastCall()).toEqual({ url: "https://api.test/structure/subjects", method: "GET" });
  });

  it("asks terms for the education week of a date, not a field named on", async () => {
    const { structure, lastCall } = setup([]);
    await structure.listTerms({ on: "2026-11-12" });
    expect(lastCall()).toEqual({
      url: "https://api.test/structure/terms?date=2026-11-12",
      method: "GET",
    });
  });

  it("lists lessons filtered by group, subject and term", async () => {
    const { structure, lastCall } = setup([]);
    await structure.listLessons({ term_id: "t1", group_id: "g1", subject_id: "s1" });
    expect(lastCall()).toEqual({
      url: "https://api.test/structure/lessons?term_id=t1&group_id=g1&subject_id=s1",
      method: "GET",
    });
  });

  it("lists buildings and the rooms of one building", async () => {
    const { structure, lastCall } = setup([]);
    await structure.listBuildings();
    expect(lastCall()).toEqual({ url: "https://api.test/structure/buildings", method: "GET" });
    await structure.listRooms({ building_id: "b1" });
    expect(lastCall()).toEqual({
      url: "https://api.test/structure/rooms?building_id=b1",
      method: "GET",
    });
  });
  it("lists a building's floor plans and stores one floor with its revision", async () => {
    const { structure, lastCall, sentBody } = setup([]);
    await structure.listFloorPlans("b1");
    expect(lastCall()).toEqual({
      url: "https://api.test/structure/floor-plans?building_id=b1",
      method: "GET",
    });
    const plan = {
      width: 400,
      height: 200,
      revision: 3,
      shapes: [
        { id: "s1", kind: "room" as const, x: 0, y: 0, w: 90, h: 70, room_id: "r1", label: null },
      ],
    };
    await structure.putFloorPlan("b1", 2, plan);
    expect(lastCall()).toEqual({
      url: "https://api.test/structure/floor-plans/b1/2",
      method: "PUT",
    });
    expect(sentBody()).toEqual(plan);
  });
});
