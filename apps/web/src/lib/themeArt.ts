/**
 * The picture of a shop theme (DSN-117), drawn by `scripts/theme-art.py`. It is dark in both
 * themes of the site and never brighter than white text can stand on (4.5:1, the script
 * checks it), so everything written on it is `text-on-grad`. Put `data-theme="dark"` on the
 * block, and its borders and plates follow.
 */
import type { Skin } from "@nova/ui-tokens";
import type { CSSProperties } from "react";
import aurora from "../assets/theme-art/aurora.webp";
import cosmos from "../assets/theme-art/cosmos.webp";
import forest from "../assets/theme-art/forest.webp";
import midnight from "../assets/theme-art/midnight.webp";
import { skinOf } from "./skin";

const ART: Readonly<Record<Skin, string>> = { midnight, forest, aurora, cosmos };

/** The background of a block with the art of `theme.*`, or null without a theme known here. */
export function themeArt(itemId: string | null | undefined): CSSProperties | null {
  const skin = skinOf(itemId);
  return skin
    ? {
        backgroundImage: `url("${ART[skin]}")`,
        backgroundSize: "cover",
        backgroundPosition: "right",
      }
    : null;
}
