import type { ItemKind } from "@nova/api-client";
import type { MessageKey } from "@nova/i18n";
import type { Translate } from "../../lib/i18n";
import type { AvatarRing } from "../../ui/Avatar";

/** The three kinds the shop sells (DF7), in the order the catalog and the page show them. */
export const KINDS: readonly ItemKind[] = ["theme", "frame", "portfolio"];

const RING_VARIANTS: ReadonlySet<string> = new Set<AvatarRing>([
  "simple",
  "silver",
  "gold",
  "neon",
]);

/** `frame.gold` -> `gold`: every catalog id is `<kind>.<variant>` (`services/api/app/shop/rules.py`). */
export function variantOf(itemId: string): string {
  return itemId.slice(itemId.indexOf(".") + 1);
}

/**
 * The worn frame's ring tier for `Avatar`, or `null` with no frame worn. A frame's
 * variant name is already one of `Avatar`'s four tiers, so no extra lookup table.
 */
export function frameRing(itemId: string | null): AvatarRing | null {
  if (!itemId) return null;
  const variant = variantOf(itemId);
  return RING_VARIANTS.has(variant) ? (variant as AvatarRing) : null;
}

/** The four looks of the portfolio (DSN-111): how the projects are laid out in the profile. */
export type Look = "minimal" | "grid" | "magazine" | "gallery";
const LOOKS: ReadonlySet<string> = new Set<Look>(["minimal", "grid", "magazine", "gallery"]);

/** The look of a `portfolio.*` item, or `null` for the plain list. */
export function lookOf(itemId: string | null): Look | null {
  if (!itemId) return null;
  const variant = variantOf(itemId);
  return LOOKS.has(variant) ? (variant as Look) : null;
}

/** The web's own name for a catalog id, in the visitor's language (the server sends ids only). */
export function itemName(t: Translate, itemId: string): string {
  return t(`shop.item.${itemId}` as MessageKey);
}
