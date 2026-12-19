/**
 * The cosmetics shop of the demo (DF7): the same catalog, prices and point rule as
 * `services/api/app/shop/rules.py`, kept in memory over the fixture's class grades.
 *
 * Points are never stored: `earned` is recomputed from the student's current class
 * grades every time, the same arithmetic as the API, so a grade corrected later moves
 * it with no extra bookkeeping. `spent` is the sum of the prices of what is bought,
 * `balance` is `earned - spent` and can run below zero after a correction downwards —
 * then nothing more can be bought, same as the real shop.
 */
import type { CosmeticsOut, ItemKind, ItemOut, ShopOut } from "@nova/api-client";
import { listGrades, studentById } from "./university";

export interface CatalogItem {
  id: string;
  kind: ItemKind;
  price: number;
}

/** `rules.CATALOG`: same ids, kinds and prices, lowest to highest within a kind. */
export const CATALOG: readonly CatalogItem[] = [
  { id: "theme.midnight", kind: "theme", price: 10 },
  { id: "theme.forest", kind: "theme", price: 20 },
  { id: "theme.aurora", kind: "theme", price: 30 },
  { id: "theme.cosmos", kind: "theme", price: 40 },
  { id: "frame.simple", kind: "frame", price: 10 },
  { id: "frame.silver", kind: "frame", price: 20 },
  { id: "frame.gold", kind: "frame", price: 30 },
  { id: "frame.neon", kind: "frame", price: 40 },
  { id: "portfolio.minimal", kind: "portfolio", price: 10 },
  { id: "portfolio.grid", kind: "portfolio", price: 20 },
  { id: "portfolio.magazine", kind: "portfolio", price: 30 },
  { id: "portfolio.gallery", kind: "portfolio", price: 40 },
];

const BY_ID = new Map(CATALOG.map((item) => [item.id, item]));

/** `rules.SCALE`: best first, a grade below the last row earns nothing. */
const SCALE: readonly (readonly [number, number])[] = [
  [90, 3],
  [75, 2],
  [50, 1],
];

function pointsFor(gradePoints: number): number {
  for (const [lowest, earned] of SCALE) {
    if (gradePoints >= lowest) return earned;
  }
  return 0;
}

/** Shop points for a student's class grades (`_earned` in `app/api/shop.py`). */
export function earnedFor(studentId: string): number {
  return listGrades({ student_id: studentId })
    .filter((row) => row.kind === "class")
    .reduce((sum, row) => sum + pointsFor(row.points), 0);
}

/** Frames of the demo classmates, by their number in the group; the rest bought nothing. */
const SEEDED_FRAMES: Readonly<Record<number, string>> = {
  3: "frame.silver",
  5: "frame.gold",
  8: "frame.neon",
  11: "frame.simple",
  14: "frame.gold",
  17: "frame.silver",
  20: "frame.neon",
  23: "frame.gold",
};

/**
 * What a classmate already wears, so the rating is not a row of plain plates. The first
 * students of a group are the demo accounts: they start with an empty shop.
 */
export function seededFrame(studentId: string): string | null {
  const number = Number(studentById(studentId)?.login.split(".").at(-1));
  return SEEDED_FRAMES[number] ?? null;
}

/** Themes some of them wear, so the rating shows its pictures (DSN-117). */
const SEEDED_THEMES: Readonly<Record<number, string>> = {
  4: "theme.cosmos",
  6: "theme.forest",
  8: "theme.aurora",
  13: "theme.midnight",
  14: "theme.cosmos",
  17: "theme.cosmos",
  18: "theme.aurora",
  21: "theme.forest",
  23: "theme.midnight",
};

export function seededTheme(studentId: string): string | null {
  const number = Number(studentById(studentId)?.login.split(".").at(-1));
  return SEEDED_THEMES[number] ?? null;
}

export class ShopError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

interface Stored {
  owned: Set<string>;
  equipped: { theme: string | null; frame: string | null; portfolio: string | null };
}

/**
 * `pointsEarned` is injectable so tests can give a student a balance without real grades.
 * `frameOf` and `themeOf` are bought before the demo starts; both together must be affordable,
 * like any other purchase, or only the frame is worn.
 */
export function createShopStore(
  pointsEarned: (studentId: string) => number = earnedFor,
  frameOf: (studentId: string) => string | null = () => null,
  themeOf: (studentId: string) => string | null = () => null,
) {
  const rows = new Map<string, Stored>();
  const row = (studentId: string): Stored => {
    let found = rows.get(studentId);
    if (!found) {
      let left = pointsEarned(studentId);
      const bought = (id: string | null): string | null => {
        const wanted = BY_ID.get(id ?? "");
        if (!wanted || left < wanted.price) return null;
        left -= wanted.price;
        return wanted.id;
      };
      const frame = bought(frameOf(studentId));
      const theme = bought(themeOf(studentId));
      found = {
        owned: new Set([frame, theme].filter((id) => id !== null)),
        equipped: { theme, frame, portfolio: null },
      };
      rows.set(studentId, found);
    }
    return found;
  };

  const spentOf = (stored: Stored): number =>
    [...stored.owned].reduce((sum, id) => sum + (BY_ID.get(id)?.price ?? 0), 0);

  const stateOf = (studentId: string): ShopOut => {
    const stored = row(studentId);
    const earned = pointsEarned(studentId);
    const spent = spentOf(stored);
    return {
      earned,
      spent,
      balance: earned - spent,
      items: CATALOG.map((item): ItemOut => ({
        id: item.id,
        kind: item.kind,
        price: item.price,
        owned: stored.owned.has(item.id),
      })),
      equipped: { ...stored.equipped },
    };
  };

  return {
    /** My balance, the catalog with what I own, and what I wear (`GET /shop`). */
    my(studentId: string): ShopOut {
      return stateOf(studentId);
    },

    /** Buys an item with my points (`POST /shop/purchases`). */
    buy(studentId: string, itemId: string): ShopOut {
      const item = BY_ID.get(itemId);
      if (!item) throw new ShopError(422, "item_unknown", "There is no such item in the shop");
      const stored = row(studentId);
      if (stored.owned.has(itemId)) {
        throw new ShopError(409, "already_owned", "This item is already bought");
      }
      const balance = pointsEarned(studentId) - spentOf(stored);
      if (balance < item.price) {
        throw new ShopError(409, "not_enough_points", "Not enough points for this item");
      }
      stored.owned.add(itemId);
      return stateOf(studentId);
    },

    /** Wears a bought item, or takes off the item of `kind` with `null` (`PUT /shop/equipped`). */
    equip(studentId: string, kind: ItemKind, itemId: string | null): ShopOut {
      const stored = row(studentId);
      if (itemId === null) {
        stored.equipped[kind] = null;
        return stateOf(studentId);
      }
      const item = BY_ID.get(itemId);
      if (!item) throw new ShopError(422, "item_unknown", "There is no such item in the shop");
      if (item.kind !== kind) throw new ShopError(422, "wrong_kind", `This item is not a ${kind}`);
      if (!stored.owned.has(itemId)) {
        throw new ShopError(409, "not_owned", "Buy this item before wearing it");
      }
      stored.equipped[kind] = itemId;
      return stateOf(studentId);
    },

    /** What a student wears, for anyone's profile — items dropped from the catalog never show. */
    cosmeticsOf(studentId: string): CosmeticsOut {
      const { equipped } = row(studentId);
      return {
        theme: equipped.theme && BY_ID.has(equipped.theme) ? equipped.theme : null,
        frame: equipped.frame && BY_ID.has(equipped.frame) ? equipped.frame : null,
        portfolio: equipped.portfolio && BY_ID.has(equipped.portfolio) ? equipped.portfolio : null,
      };
    },
  };
}

export type DemoShop = ReturnType<typeof createShopStore>;
