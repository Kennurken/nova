import { describe, expect, it, vi } from "vitest";
import { createApiClient } from "./index.js";
import { createStudentsApi } from "./students.js";

function setup(body: unknown = []) {
  const fetchMock = vi.fn<typeof fetch>(
    async () =>
      new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } }),
  );
  const students = createStudentsApi(
    createApiClient({ baseUrl: "https://api.test", fetch: fetchMock }),
  );
  const lastCall = () => {
    const call = fetchMock.mock.calls.at(-1);
    if (!call) throw new Error("fetch was not called");
    return { url: String(call[0]), method: (call[1] ?? {}).method };
  };
  return { students, lastCall };
}

describe("createStudentsApi", () => {
  it("searches by a part of the name or login", async () => {
    const { students, lastCall } = setup();
    await students.search({ q: "алиха" });
    expect(lastCall()).toEqual({
      url: "https://api.test/students?q=%D0%B0%D0%BB%D0%B8%D1%85%D0%B0",
      method: "GET",
    });
  });

  it("reads the signed-in student's place of study", async () => {
    const { students, lastCall } = setup({});
    await students.me();
    expect(lastCall()).toEqual({ url: "https://api.test/students/me", method: "GET" });
  });

  it("reads one student's card", async () => {
    const { students, lastCall } = setup({});
    await students.get("student1");
    expect(lastCall()).toEqual({ url: "https://api.test/students/student1", method: "GET" });
  });
});
