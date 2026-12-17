/**
 * The drawing inside the plan's rectangles: glyphs, doors and furniture seen from
 * above. Each piece is one `<path>` in plan units, so a floor stays light to pan.
 */
import type { PlanShape, PlanShapeKind } from "@nova/api-client";
import type { Rect } from "../../lib/plan/geometry";
import type { RoomUse } from "./roomUse";

export type GlyphName = RoomUse | "stairs" | "elevator" | "wc" | "entrance";

/** Line glyphs on a 16 × 16 grid, the same weight as `ui/icons.tsx`. */
const GLYPHS: Record<GlyphName, string> = {
  // A screen on a stand.
  lecture: "M2 3h12M3 3v7h10V3M8 10v3M5.5 13.5 8 11l2.5 2.5",
  // An open book.
  practice:
    "M8 4.5C6.5 3.2 4.5 3 2 3v9c2.5 0 4.5.2 6 1.5 1.5-1.3 3.5-1.5 6-1.500V3c-2.5 0-4.5.2-6 1.500v9",
  // A flask.
  lab: "M6 2.500h4M6.8 2.500v4L3.2 12.200a1 1 0 0 0 .85 1.300h7.900a1 1 0 0 0 .85-1.300L9.2 6.500v-4M5 10h6",
  stairs: "M2 13.500h3.500v-3.500H9V6.500h3.500V3H14",
  elevator: "M3 2.500h10v11H3zM5.8 7 8 4.7 10.2 7M5.8 9.2 8 11.500l2.2-2.3",
  wc: "M4.5 4.200a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.400M4.5 6v7.500M2.5 6.200h4v4h-4zM11.5 4.200a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.400M11.5 6 9.3 10.500h4.400zM11.5 10.500v3",
  entrance: "M8.5 2.500H13v11H8.500M2 8h7M6.5 5.2 9.3 8l-2.8 2.8",
};

export function glyphOf(kind: PlanShapeKind, use: RoomUse | null): GlyphName | null {
  if (kind === "room") return use;
  if (kind === "hall") return "lecture";
  return kind === "corridor" || kind === "label" ? null : kind;
}

export function PlanGlyph({
  name,
  cx,
  cy,
  size,
  className,
}: {
  name: GlyphName;
  cx: number;
  cy: number;
  size: number;
  className: string;
}) {
  const scale = size / 16;
  return (
    <path
      d={GLYPHS[name]}
      transform={`translate(${cx - size / 2} ${cy - size / 2}) scale(${scale})`}
      className={className}
      aria-hidden="true"
    />
  );
}

/** Rounded box as a path piece. */
const box = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}z`;

/**
 * Furniture for `area`, as one path: rows of seats facing a board for lectures, pairs of
 * desks for practice, long benches with stools for labs. Empty when there is no room.
 */
export function furniturePath(use: RoomUse, area: Rect): string {
  if (area.w < 24 || area.h < 10) return "";
  const parts: string[] = [];
  const grid = (
    w: number,
    h: number,
    gapX: number,
    gapY: number,
    draw: (x: number, y: number) => string,
  ) => {
    const columns = Math.floor((area.w + gapX) / (w + gapX));
    const rows = Math.floor((area.h + gapY) / (h + gapY));
    for (let row = 0; row < rows; row += 1)
      for (let column = 0; column < columns; column += 1)
        parts.push(draw(area.x + column * (w + gapX), area.y + row * (h + gapY)));
  };
  if (use === "lecture") grid(4, 3.5, 2.5, 4, (x, y) => box(x, y, 4, 3.5));
  else if (use === "practice")
    grid(
      11,
      8,
      5,
      4,
      (x, y) =>
        `${box(x, y, 11, 4)}${box(x + 1.5, y + 5.5, 3, 2.5)}${box(x + 6.5, y + 5.5, 3, 2.5)}`,
    );
  else
    grid(
      26,
      9,
      7,
      4,
      (x, y) =>
        `${box(x, y, 26, 5)}${[3, 11.5, 20].map((dx) => box(x + dx, y + 6.5, 3, 2.5)).join("")}`,
    );
  return parts.join("");
}

const DOOR = 10;

export interface Door {
  /** The gap in the wall. */
  gap: string;
  /** The open leaf and its swing. */
  leaf: string;
}

/** A door onto the corridor (or lobby) the place touches, or `null` if it touches none. */
export function doorOf(place: PlanShape, around: readonly PlanShape[]): Door | null {
  for (const way of around) {
    if (way.kind !== "corridor" && way.kind !== "entrance") continue;
    const left = Math.max(place.x, way.x);
    const right = Math.min(place.x + place.w, way.x + way.w);
    const below = place.y + place.h === way.y;
    const above = way.y + way.h === place.y;
    if (!(below || above) || right - left < DOOR * 2.5) continue;
    // Below the number and the icon there is nothing to the right; above, the gap between them.
    const at = left + (right - left) * (below ? 0.84 : 0.66) - DOOR / 2;
    const y = below ? place.y + place.h : place.y;
    const into = below ? -1 : 1;
    return {
      gap: `M${at} ${y}h${DOOR}`,
      leaf: `M${at} ${y}v${into * DOOR}A${DOOR} ${DOOR} 0 0 ${below ? 1 : 0} ${at + DOOR} ${y}`,
    };
  }
  return null;
}
