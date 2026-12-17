import { describe, expect, it, vi } from "vitest";
import { createBookingsApi } from "./bookings.js";
import { ApiError, createApiClient } from "./index.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("createBookingsApi", () => {
  it("builds the read urls", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => json([]));
    const api = createBookingsApi(
      createApiClient({ baseUrl: "https://api.test", fetch: fetchMock }),
    );
    await api.slots();
    await api.day("2026-12-21");
    await api.day("2026-12-21", "b1");
    await api.free({ date: "2026-12-21", slot: 2, seats: 25 });
    await api.mine();
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      "https://api.test/bookings/slots",
      "https://api.test/bookings/day?date=2026-12-21",
      "https://api.test/bookings/day?date=2026-12-21&building_id=b1",
      "https://api.test/bookings/free?date=2026-12-21&slot=2&seats=25",
      "https://api.test/bookings/mine",
    ]);
  });

  it("books and cancels", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
    const api = createBookingsApi(
      createApiClient({ baseUrl: "https://api.test", fetch: fetchMock }),
    );
    await api.book({ room_id: "r1", date: "2026-12-22", slot: 1, purpose: "Консультация" });
    await api.cancel("k1");
    const [bookUrl, bookInit] = fetchMock.mock.calls[0] ?? [];
    const [cancelUrl, cancelInit] = fetchMock.mock.calls[1] ?? [];
    expect([String(bookUrl), bookInit?.method]).toEqual(["https://api.test/bookings", "POST"]);
    expect(JSON.parse(String(bookInit?.body))).toEqual({
      room_id: "r1",
      date: "2026-12-22",
      slot: 1,
      purpose: "Консультация",
    });
    expect([String(cancelUrl), cancelInit?.method]).toEqual([
      "https://api.test/bookings/k1",
      "DELETE",
    ]);
  });

  it("surfaces slot_taken as the error code", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      json({ message: "taken", code: "slot_taken" }, 409),
    );
    const api = createBookingsApi(
      createApiClient({ baseUrl: "https://api.test", fetch: fetchMock }),
    );
    const error = await api.book({ room_id: "r1", date: "2026-12-22", slot: 1 }).catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe("slot_taken");
  });
});
