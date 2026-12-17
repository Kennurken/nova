import { describe, expect, it, vi } from "vitest";
import { createApiClient } from "./index.js";
import { createRatingsApi } from "./ratings.js";

describe("createRatingsApi", () => {
  it("asks for a group and for the departments in a term", async () => {
    const fetchMock = vi.fn<typeof fetch>(
      async () => new Response("[]", { headers: { "content-type": "application/json" } }),
    );
    const ratings = createRatingsApi(
      createApiClient({ baseUrl: "https://api.test", fetch: fetchMock }),
    );
    await ratings.group("g1", "t1");
    await ratings.departments("t1");
    await ratings.signals("g1", "t1");
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      "https://api.test/ratings/groups/g1?term_id=t1",
      "https://api.test/ratings/departments?term_id=t1",
      "https://api.test/ratings/groups/g1/signals?term_id=t1",
    ]);
  });
});
