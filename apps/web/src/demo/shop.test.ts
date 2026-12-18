import { describe, expect, it } from "vitest";
import { CATALOG, createShopStore, earnedFor, ShopError } from "./shop";

function code(run: () => unknown): string {
  try {
    run();
    throw new Error("expected to throw");
  } catch (error) {
    if (error instanceof ShopError) return error.code;
    throw error;
  }
}

describe("CATALOG", () => {
  it("has the twelve items of services/api/app/shop/rules.py, ascending by price within a kind", () => {
    expect(CATALOG).toHaveLength(12);
    for (const kind of ["theme", "frame", "portfolio"] as const) {
      const prices = CATALOG.filter((item) => item.kind === kind).map((item) => item.price);
      expect(prices).toEqual([10, 20, 30, 40]);
    }
  });
});

describe("earnedFor", () => {
  it("earns nothing for a student with no grades at all", () => {
    expect(earnedFor("nobody")).toBe(0);
  });
});

describe("createShopStore", () => {
  it("starts a fresh student at zero spent, equal to their earned balance", () => {
    const shop = createShopStore(() => 25);
    expect(shop.my("s1")).toEqual({
      earned: 25,
      spent: 0,
      balance: 25,
      items: CATALOG.map((item) => ({ ...item, owned: false })),
      equipped: { theme: null, frame: null, portfolio: null },
    });
  });

  it("refuses to buy with too few points, an unknown id, or the same item twice", () => {
    const poor = createShopStore(() => 5);
    expect(code(() => poor.buy("s1", "theme.midnight"))).toBe("not_enough_points");
    expect(code(() => poor.buy("s1", "theme.nope"))).toBe("item_unknown");

    const rich = createShopStore(() => 100);
    const bought = rich.buy("s1", "theme.midnight");
    expect(bought.spent).toBe(10);
    expect(bought.balance).toBe(90);
    expect(bought.items.find((item) => item.id === "theme.midnight")?.owned).toBe(true);
    expect(code(() => rich.buy("s1", "theme.midnight"))).toBe("already_owned");
  });

  it("keeps one student's purchases apart from another's", () => {
    const shop = createShopStore(() => 100);
    shop.buy("s1", "theme.midnight");
    expect(shop.my("s1").spent).toBe(10);
    expect(shop.my("s2").spent).toBe(0);
  });

  it("recounts the balance from the latest points every time, with no points stored", () => {
    let points = 10;
    const shop = createShopStore(() => points);
    shop.buy("s1", "theme.midnight");
    expect(shop.my("s1").balance).toBe(0);
    points = 0; // a grade correction downwards
    expect(shop.my("s1").balance).toBe(-10);
    expect(code(() => shop.buy("s1", "frame.simple"))).toBe("not_enough_points");
  });

  it("refuses to wear the wrong kind, or an item never bought", () => {
    const shop = createShopStore(() => 100);
    expect(code(() => shop.equip("s1", "frame", "theme.midnight"))).toBe("wrong_kind");
    expect(code(() => shop.equip("s1", "frame", "frame.simple"))).toBe("not_owned");
    expect(code(() => shop.equip("s1", "frame", "frame.nope"))).toBe("item_unknown");
  });

  it("wears a bought item and takes it off with a null id", () => {
    const shop = createShopStore(() => 100);
    shop.buy("s1", "frame.gold");
    const worn = shop.equip("s1", "frame", "frame.gold");
    expect(worn.equipped).toEqual({ theme: null, frame: "frame.gold", portfolio: null });
    expect(shop.cosmeticsOf("s1").frame).toBe("frame.gold");
    const taken = shop.equip("s1", "frame", null);
    expect(taken.equipped.frame).toBeNull();
    expect(shop.cosmeticsOf("s1").frame).toBeNull();
  });

  it("equipping a new item of the same kind replaces the old one", () => {
    const shop = createShopStore(() => 100);
    shop.buy("s1", "theme.midnight");
    shop.buy("s1", "theme.forest");
    shop.equip("s1", "theme", "theme.midnight");
    const next = shop.equip("s1", "theme", "theme.forest");
    expect(next.equipped.theme).toBe("theme.forest");
  });
});
