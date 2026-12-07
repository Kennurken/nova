import { describe, expect, it, vi } from "vitest";
import { createApiClient } from "./index.js";
import { createLeadsApi } from "./leads.js";

describe("createLeadsApi", () => {
  it("posts a pilot request to the public endpoint", async () => {
    const fetchMock = vi.fn<typeof fetch>(
      async () =>
        new Response(JSON.stringify({ status: "received" }), {
          status: 202,
          headers: { "content-type": "application/json" },
        }),
    );
    const leads = createLeadsApi(
      createApiClient({ baseUrl: "https://api.test", fetch: fetchMock }),
    );
    const result = await leads.requestPilot({
      university_name: "Демо-университет",
      city: "Астана",
      contact_name: "Айгерим",
      contact_role: "it",
      email: "it@demo.example",
      language: "ru",
      consent: true,
      consent_version: "2026-12-07",
    });
    expect(result).toEqual({ status: "received" });
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe("https://api.test/public/pilot-requests");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toMatchObject({ consent: true, contact_role: "it" });
  });
});
