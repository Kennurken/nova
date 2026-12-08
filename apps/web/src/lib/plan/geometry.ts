/**
 * Floor plan geometry (FE8, U5). A plan is a list of axis-aligned rectangles in whole
 * decimetres (`PlanShape` in `@nova/api-client`); this module holds the arithmetic both
 * the map and the editor need: bounds, hit tests, the grid, and a starting layout built
 * from a floor's rooms when nobody has drawn the floor yet.
 */

import type { PlanShape, PlanShapeKind, RoomOut } from "@nova/api-client";

/** Editors snap to half a metre. */
export const GRID = 5;
/** Margin around the drawing when it is fitted into a panel, decimetres. */
export const FIT_MARGIN = 20;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Kinds that are places with a door plate and may point at a directory room. */
export const PLACE_KINDS: ReadonlySet<PlanShapeKind> = new Set(["room", "hall"]);

export function isPlace(shape: Pick<PlanShape, "kind">): boolean {
  return PLACE_KINDS.has(shape.kind);
}

export function snap(value: number, step = GRID): number {
  return Math.round(value / step) * step;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Smallest rectangle around all of `rects`, or `null` for none. */
export function boundsOf(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const r of rects) {
    left = Math.min(left, r.x);
    top = Math.min(top, r.y);
    right = Math.max(right, r.x + r.w);
    bottom = Math.max(bottom, r.y + r.h);
  }
  return { x: left, y: top, w: right - left, h: bottom - top };
}

export function contains(rect: Rect, x: number, y: number): boolean {
  return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
}

export function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

export function centerOf(rect: Rect): { x: number; y: number } {
  return { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
}

/** Area in square metres, one decimal: 90 × 70 dm is 63 m². */
export function areaM2(rect: Pick<Rect, "w" | "h">): number {
  return Math.round((rect.w * rect.h) / 10) / 10;
}

/** Decimetres as metres for people: 90 → "9", 45 → "4,5" (the locale's decimal sign). */
export function metres(dm: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(dm / 10);
}

/** Size of the place's number on the plan: as large as fits, never louder than 22 dm. */
export function numberSize(rect: Pick<Rect, "w" | "h">, text: string): number {
  const byWidth = (rect.w * 0.78) / Math.max(text.length * 0.62, 1);
  return Math.max(6, Math.min(22, rect.h * 0.34, byWidth));
}

const ROOM_W = 90;
const ROOM_H = 70;
const CORRIDOR_H = 30;
const SERVICE_W = 40;

let draftCounter = 0;

/** A fresh shape id; unique inside one plan, which is all `PlanShape.id` promises. */
export function newShapeId(): string {
  draftCounter += 1;
  return `s${Date.now().toString(36)}${draftCounter.toString(36)}`;
}

function shape(kind: PlanShapeKind, x: number, y: number, w: number, h: number, id: string) {
  return { id, kind, x, y, w, h, room_id: null, label: null } satisfies PlanShape;
}

/**
 * A plausible floor for `rooms` nobody has drawn yet: two rows of rooms along a
 * corridor, stairs at both ends, a lift and toilets beside them. Ids are stable for the
 * same rooms, so the map does not reshuffle between renders.
 */
export function autoLayout(rooms: readonly RoomOut[]): {
  width: number;
  height: number;
  shapes: PlanShape[];
} {
  const sorted = [...rooms].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true }),
  );
  const perRow = Math.max(1, Math.ceil(sorted.length / 2));
  const inner = SERVICE_W * 2 + perRow * ROOM_W;
  const top = FIT_MARGIN;
  const left = FIT_MARGIN;
  const corridorY = top + ROOM_H;
  const bottomY = corridorY + CORRIDOR_H;

  const shapes: PlanShape[] = [
    shape("corridor", left, corridorY, inner, CORRIDOR_H, "auto-corridor"),
    shape("stairs", left, top, SERVICE_W, ROOM_H, "auto-stairs-a"),
    shape("wc", left + SERVICE_W + perRow * ROOM_W, top, SERVICE_W, ROOM_H, "auto-wc"),
    shape("elevator", left, bottomY, SERVICE_W, ROOM_H, "auto-lift"),
    shape(
      "stairs",
      left + SERVICE_W + perRow * ROOM_W,
      bottomY,
      SERVICE_W,
      ROOM_H,
      "auto-stairs-b",
    ),
  ];
  sorted.forEach((room, index) => {
    const upper = index < perRow;
    const column = upper ? index : index - perRow;
    shapes.push({
      ...shape(
        "room",
        left + SERVICE_W + column * ROOM_W,
        upper ? top : bottomY,
        ROOM_W,
        ROOM_H,
        `auto-${room.id}`,
      ),
      room_id: room.id,
    });
  });
  return {
    width: inner + FIT_MARGIN * 2,
    height: ROOM_H * 2 + CORRIDOR_H + FIT_MARGIN * 2,
    shapes,
  };
}

/** The drawn part of a plan, for fitting: its shapes' bounds, or the whole sheet if empty. */
export function contentBounds(plan: { width: number; height: number; shapes: readonly Rect[] }) {
  return boundsOf(plan.shapes) ?? { x: 0, y: 0, w: plan.width, h: plan.height };
}

/**
 * The place a keyboard arrow leads to from `from`: the nearest place whose centre lies
 * in that direction, preferring ones straight ahead over ones off to the side.
 */
export function nextInDirection<T extends Rect>(
  from: T,
  candidates: readonly T[],
  direction: "left" | "right" | "up" | "down",
): T | null {
  const origin = centerOf(from);
  let best: T | null = null;
  let bestScore = Infinity;
  for (const candidate of candidates) {
    if (candidate === from) continue;
    const c = centerOf(candidate);
    const dx = c.x - origin.x;
    const dy = c.y - origin.y;
    const ahead =
      direction === "left" ? -dx : direction === "right" ? dx : direction === "up" ? -dy : dy;
    if (ahead <= 1) continue;
    const side = direction === "left" || direction === "right" ? Math.abs(dy) : Math.abs(dx);
    const score = ahead + side * 2;
    if (score < bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}
