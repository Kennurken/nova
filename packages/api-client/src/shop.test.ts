import { describe, expect, it, vi } from "vitest";
import { ApiError, createApiClient } from "./index.js";
import { createShopApi, type ShopOut } from "./shop.js";

const STATE: ShopOut = {
  balance: 12,
  earned: 32,
  spent: 20,
  items: [
    { id: "theme-ocean", kind: "theme", price: 20, owned: true },
    { id: "frame-gold", kind: "frame", price: 40, owned: false },
  ],
  equipped: { theme: "theme-ocean", frame: null, portfolio: null },
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function setup(respond: () => Response = () => json(STATE)) {
  const fetchMock = vi.fn<typeof fetch>(async () => respond());
  const shop = createShopApi(createApiClient({ baseUrl: "https://api.test", fetch: fetchMock }));
  const call = (index: number) => {
    const [url, init] = fetchMock.mock.calls[index] ?? [];
    return {
      url: String(url),
      method: init?.method,
      body: typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : undefined,
    };
  };
  return { shop, call };
}

describe("createShopApi", () => {
  it("reads my shop and parses it", async () => {
    const { shop, call } = setup();
    expect(await shop.my()).toEqual(STATE);
    expect(call(0)).toEqual({ url: "https://api.test/shop", method: "GET", body: undefined });
  });

  it("buys an item", async () => {
    const { shop, call } = setup(() => json(STATE, 201));
    expect(await shop.buy("theme-ocean")).toEqual(STATE);
    expect(call(0)).toEqual({
      url: "https://api.test/shop/purchases",
      method: "POST",
      body: { item_id: "theme-ocean" },
    });
  });

  it("wears an item and takes it off", async () => {
    const { shop, call } = setup();
    await shop.equip("theme", "theme-ocean");
    await shop.equip("frame", null);
    expect(call(0)).toEqual({
      url: "https://api.test/shop/equipped",
      method: "PUT",
      body: { kind: "theme", item_id: "theme-ocean" },
    });
    expect(call(1)).toEqual({
      url: "https://api.test/shop/equipped",
      method: "PUT",
      body: { kind: "frame", item_id: null },
    });
  });

  it.each([
    [409, "not_enough_points", (s: ReturnType<typeof createShopApi>) => s.buy("frame-gold")],
    [409, "already_owned", (s: ReturnType<typeof createShopApi>) => s.buy("theme-ocean")],
    [422, "item_unknown", (s: ReturnType<typeof createShopApi>) => s.buy("nope")],
    [409, "not_owned", (s: ReturnType<typeof createShopApi>) => s.equip("frame", "frame-gold")],
    [422, "wrong_kind", (s: ReturnType<typeof createShopApi>) => s.equip("frame", "theme-ocean")],
  ])("surfaces %i %s as the error code", async (status, code, act) => {
    const { shop } = setup(() => json({ code, message: "refused" }, status));
    const error: unknown = await act(shop).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(status);
    expect((error as ApiError).code).toBe(code);
  });
});
