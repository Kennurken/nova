import type { ApiClient } from "./index.js";

/** The kinds of looks of `services/api/app/shop/rules.py`; one item of each can be worn. */
export type ItemKind = "theme" | "frame" | "portfolio";

/** A catalog item. Names and pictures are the web's: the API sends only the id. */
export interface ItemOut {
  id: string;
  kind: ItemKind;
  price: number;
  owned: boolean;
}

/** Item ids a student wears, one per kind; null when nothing is worn. */
export interface CosmeticsOut {
  theme: string | null;
  frame: string | null;
  portfolio: string | null;
}

/** My shop, as `GET /shop` and every change answer. */
export interface ShopOut {
  /** `earned - spent`; below zero after a grade was corrected downwards. */
  balance: number;
  /** Everything earned: grades and confirmed peer help together. */
  earned: number;
  /**
   * The part of `earned` that came from confirmed peer help (DF12). The API always sends
   * it; optional here so the demo's own shop states stay valid without it.
   */
  help_points?: number;
  spent: number;
  items: ItemOut[];
  equipped: CosmeticsOut;
}

/**
 * Error codes of `buy` and `equip`: `already_owned`, `not_enough_points`, `not_owned`
 * (409); `item_unknown`, `wrong_kind` (422).
 */
export type ShopErrorCode =
  "already_owned" | "not_enough_points" | "not_owned" | "item_unknown" | "wrong_kind";

/** Typed calls for `/shop/*` (DF7). Students and group leaders, their own shop only. */
export function createShopApi(client: ApiClient) {
  return {
    /** My balance, the catalog with what I own, and what I wear. */
    my: () => client.get<ShopOut>("/shop"),
    /** Buys an item with my points; answers 201 with the new state. */
    buy: (itemId: string) => client.post<ShopOut>("/shop/purchases", { item_id: itemId }),
    /** Wears a bought item, or takes off the item of `kind` with `null`. */
    equip: (kind: ItemKind, itemId: string | null) =>
      client.put<ShopOut>("/shop/equipped", { kind, item_id: itemId }),
  };
}

export type ShopApi = ReturnType<typeof createShopApi>;
