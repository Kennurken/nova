import { describe, expect, it, vi } from "vitest";
import { createHelpApi, type HelpOut } from "./help.js";
import { ApiError, createApiClient } from "./index.js";

const MARK: HelpOut = {
  id: "h1",
  helper: { id: "s1", full_name: "Student One" },
  helped: { id: "s2", full_name: "Student Two" },
  subject_id: "sub1",
  subject_name: "Programming",
  note: "loops",
  status: "pending",
  created_at: "2026-12-16T06:00:00Z",
  decided_at: null,
  points: 0,
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function setup(respond: () => Response = () => json(MARK)) {
  const fetchMock = vi.fn<typeof fetch>(async () => respond());
  const help = createHelpApi(createApiClient({ baseUrl: "https://api.test", fetch: fetchMock }));
  const call = (index: number) => {
    const [url, init] = fetchMock.mock.calls[index] ?? [];
    return {
      url: String(url),
      method: init?.method,
      body: typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : undefined,
    };
  };
  return { help, call, fetchMock };
}

describe("createHelpApi", () => {
  it("reads suggestions, my marks and a group's", async () => {
    const { help, call } = setup(() => json([]));
    await help.suggestions();
    await help.mine();
    await help.group("g1");
    expect([0, 1, 2].map((i) => [call(i).method, call(i).url])).toEqual([
      ["GET", "https://api.test/help/suggestions"],
      ["GET", "https://api.test/help/mine"],
      ["GET", "https://api.test/help/groups/g1"],
    ]);
  });

  it("claims help", async () => {
    const { help, call } = setup(() => json(MARK, 201));
    expect(await help.claim({ helped_id: "s2", subject_id: "sub1", note: "loops" })).toEqual(MARK);
    expect(call(0)).toEqual({
      url: "https://api.test/help",
      method: "POST",
      body: { helped_id: "s2", subject_id: "sub1", note: "loops" },
    });
  });

  it("decides, revokes and withdraws a mark", async () => {
    const { help, call, fetchMock } = setup();
    await help.confirm("h1");
    await help.decline("h1");
    await help.revoke("h1");
    fetchMock.mockImplementationOnce(async () => new Response(null, { status: 204 }));
    expect(await help.withdraw("h1")).toBeUndefined();
    expect([0, 1, 2, 3].map((i) => [call(i).method, call(i).url])).toEqual([
      ["POST", "https://api.test/help/h1/confirm"],
      ["POST", "https://api.test/help/h1/decline"],
      ["POST", "https://api.test/help/h1/revoke"],
      ["DELETE", "https://api.test/help/h1"],
    ]);
  });

  it.each([
    [422, "helper_too_weak"],
    [409, "weekly_limit"],
    [409, "pair_cooldown"],
  ])("surfaces %i %s as the error code", async (status, code) => {
    const { help } = setup(() => json({ code, message: "refused" }, status));
    const error: unknown = await help
      .claim({ helped_id: "s2", subject_id: "sub1" })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(status);
    expect((error as ApiError).code).toBe(code);
  });
});
