/**
 * Snapping for the map editor (U5, DSN-053): a moved or resized shape sticks to the edges
 * and centres of its neighbours when it comes within a few screen pixels of them, and to
 * the half-metre grid otherwise. Each stuck line comes back as a guide to draw.
 */

import { snap, type Rect } from "../../lib/plan/geometry";

export interface Guide {
  /** "x": a vertical line at x = `at`; "y": a horizontal one. */
  axis: "x" | "y";
  at: number;
  from: number;
  to: number;
}

const linesX = (r: Rect) => [r.x, r.x + r.w / 2, r.x + r.w];
const linesY = (r: Rect) => [r.y, r.y + r.h / 2, r.y + r.h];

interface Hit {
  delta: number;
  at: number;
  other: Rect;
}

/** The closest neighbour line to any of `mine`, if within `threshold`. */
function nearest(
  mine: readonly number[],
  others: readonly Rect[],
  lines: (r: Rect) => number[],
  threshold: number,
): Hit | null {
  let best: Hit | null = null;
  for (const other of others) {
    for (const line of lines(other)) {
      for (const own of mine) {
        const delta = line - own;
        if (Math.abs(delta) <= threshold && (!best || Math.abs(delta) < Math.abs(best.delta))) {
          best = { delta, at: line, other };
        }
      }
    }
  }
  return best;
}

function guide(axis: "x" | "y", at: number, a: Rect, b: Rect): Guide {
  const lo = axis === "x" ? Math.min(a.y, b.y) : Math.min(a.x, b.x);
  const hi = axis === "x" ? Math.max(a.y + a.h, b.y + b.h) : Math.max(a.x + a.w, b.x + b.w);
  return { axis, at, from: lo, to: hi };
}

/** Where a dragged rectangle lands. `threshold` in plan units (a few pixels at this zoom). */
export function snapMove(
  rect: Rect,
  others: readonly Rect[],
  threshold: number,
  free = false,
): { x: number; y: number; guides: Guide[] } {
  if (free) return { x: Math.round(rect.x), y: Math.round(rect.y), guides: [] };
  const hx = nearest(linesX(rect), others, linesX, threshold);
  const hy = nearest(linesY(rect), others, linesY, threshold);
  // A neighbour's own centre line (r.x + r.w / 2) is fractional when its side is odd; the
  // contract wants whole decimetres (PlanShape in @nova/api-client), so round after snapping.
  const x = Math.round(hx ? rect.x + hx.delta : snap(rect.x));
  const y = Math.round(hy ? rect.y + hy.delta : snap(rect.y));
  const placed = { ...rect, x, y };
  const guides: Guide[] = [];
  if (hx) guides.push(guide("x", hx.at, placed, hx.other));
  if (hy) guides.push(guide("y", hy.at, placed, hy.other));
  return { x: Math.max(0, x), y: Math.max(0, y), guides };
}

export type Edge = "left" | "right" | "top" | "bottom";

/** Snaps the moving edges of a resized rectangle; the opposite edges stay put. */
export function snapResize(
  rect: Rect,
  edges: readonly Edge[],
  others: readonly Rect[],
  threshold: number,
  free = false,
): { rect: Rect; guides: Guide[] } {
  let { x, y, w, h } = rect;
  const guides: Guide[] = [];
  const stick = (value: number, axis: "x" | "y") => {
    if (free) return Math.round(value);
    const hit = nearest([value], others, axis === "x" ? linesX : linesY, threshold);
    if (!hit) return snap(value);
    guides.push(guide(axis, hit.at, rect, hit.other));
    // A neighbour's own centre line is fractional when its side is odd; round to decimetres.
    return Math.round(hit.at);
  };
  if (edges.includes("left")) {
    const left = stick(x, "x");
    w += x - left;
    x = left;
  }
  if (edges.includes("right")) w = stick(x + w, "x") - x;
  if (edges.includes("top")) {
    const top = stick(y, "y");
    h += y - top;
    y = top;
  }
  if (edges.includes("bottom")) h = stick(y + h, "y") - y;
  return { rect: { x, y, w, h }, guides };
}
