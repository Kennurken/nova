/**
 * The map editor's document (U5): one floor's shapes, the selection and an undo history.
 * Pure functions over plain data so every change is testable and a whole gesture (a drag,
 * a resize) is one history step: the canvas previews it and commits once on release.
 */

import type { PlanShape, PlanShapeKind } from "@nova/api-client";
import { GRID, boundsOf, isPlace, newShapeId, snap } from "../../lib/plan/geometry";

/** DSN-055: at least 200 steps back. */
export const HISTORY_LIMIT = 200;
/** Smallest shape: half a metre either way. */
export const MIN_SIZE = GRID;

export interface EditorDoc {
  shapes: PlanShape[];
  selection: string[];
  past: PlanShape[][];
  future: PlanShape[][];
}

export function createDoc(shapes: readonly PlanShape[]): EditorDoc {
  return { shapes: shapes.map((s) => ({ ...s })), selection: [], past: [], future: [] };
}

/** A new version of the shapes, with the old one on the undo stack. */
export function commit(doc: EditorDoc, shapes: PlanShape[], selection = doc.selection): EditorDoc {
  if (shapes === doc.shapes) return { ...doc, selection };
  const past = [...doc.past, doc.shapes];
  if (past.length > HISTORY_LIMIT) past.shift();
  const alive = new Set(shapes.map((s) => s.id));
  return { shapes, selection: selection.filter((id) => alive.has(id)), past, future: [] };
}

export function undo(doc: EditorDoc): EditorDoc {
  const previous = doc.past.at(-1);
  if (!previous) return doc;
  const alive = new Set(previous.map((s) => s.id));
  return {
    shapes: previous,
    selection: doc.selection.filter((id) => alive.has(id)),
    past: doc.past.slice(0, -1),
    future: [doc.shapes, ...doc.future],
  };
}

export function redo(doc: EditorDoc): EditorDoc {
  const [next, ...rest] = doc.future;
  if (!next) return doc;
  const alive = new Set(next.map((s) => s.id));
  return {
    shapes: next,
    selection: doc.selection.filter((id) => alive.has(id)),
    past: [...doc.past, doc.shapes],
    future: rest,
  };
}

export function select(doc: EditorDoc, ids: readonly string[], add = false): EditorDoc {
  if (!add) return { ...doc, selection: [...ids] };
  const next = new Set(doc.selection);
  for (const id of ids) {
    if (next.has(id)) next.delete(id);
    else next.add(id);
  }
  return { ...doc, selection: [...next] };
}

/** Default size of a new shape of each kind, decimetres. */
export const DEFAULT_SIZE: Record<PlanShapeKind, { w: number; h: number }> = {
  room: { w: 90, h: 70 },
  hall: { w: 180, h: 90 },
  corridor: { w: 200, h: 30 },
  stairs: { w: 40, h: 70 },
  elevator: { w: 30, h: 30 },
  wc: { w: 40, h: 50 },
  entrance: { w: 60, h: 30 },
  label: { w: 60, h: 15 },
};

/** A new shape of `kind` centred on a plan point (or filling `rect`), snapped to the grid. */
export function makeShape(
  kind: PlanShapeKind,
  at: { x: number; y: number; w?: number; h?: number },
  label: string | null = null,
): PlanShape {
  const size = DEFAULT_SIZE[kind];
  const w = Math.max(MIN_SIZE, snap(at.w ?? size.w));
  const h = Math.max(MIN_SIZE, snap(at.h ?? size.h));
  const x = at.w === undefined ? snap(at.x - w / 2) : snap(at.x);
  const y = at.h === undefined ? snap(at.y - h / 2) : snap(at.y);
  return {
    id: newShapeId(),
    kind,
    x: Math.max(0, x),
    y: Math.max(0, y),
    w,
    h,
    room_id: null,
    label,
  };
}

export function addShape(doc: EditorDoc, shape: PlanShape): EditorDoc {
  return commit(doc, [...doc.shapes, shape], [shape.id]);
}

/** Change fields of some shapes; `room_id` is dropped from kinds that cannot carry one. */
export function patchShapes(
  shapes: readonly PlanShape[],
  ids: readonly string[],
  patch: (shape: PlanShape) => Partial<PlanShape>,
): PlanShape[] {
  const targets = new Set(ids);
  let changed = false;
  const next = shapes.map((shape) => {
    if (!targets.has(shape.id)) return shape;
    const merged = { ...shape, ...patch(shape) };
    const clean: PlanShape = {
      ...merged,
      x: Math.max(0, merged.x),
      y: Math.max(0, merged.y),
      w: Math.max(MIN_SIZE, merged.w),
      h: Math.max(MIN_SIZE, merged.h),
      room_id: isPlace(merged) ? merged.room_id : null,
    };
    if (
      clean.x !== shape.x ||
      clean.y !== shape.y ||
      clean.w !== shape.w ||
      clean.h !== shape.h ||
      clean.kind !== shape.kind ||
      clean.room_id !== shape.room_id ||
      clean.label !== shape.label
    ) {
      changed = true;
      return clean;
    }
    return shape;
  });
  return changed ? next : (shapes as PlanShape[]);
}

/** A room is on the plan at most once: linking it here unlinks it from any other shape. */
export function linkRoom(doc: EditorDoc, id: string, roomId: string | null): EditorDoc {
  const shapes = doc.shapes.map((s) =>
    s.id !== id && roomId !== null && s.room_id === roomId ? { ...s, room_id: null } : s,
  );
  return commit(
    doc,
    patchShapes(shapes, [id], () => ({ room_id: roomId })),
  );
}

export function moveBy(doc: EditorDoc, ids: readonly string[], dx: number, dy: number): EditorDoc {
  // A group moves as one: it stops at the sheet's edge together, keeping its shape.
  const group = doc.shapes.filter((s) => ids.includes(s.id));
  const box = boundsOf(group);
  if (!box) return doc;
  const sx = Math.max(dx, -box.x);
  const sy = Math.max(dy, -box.y);
  return commit(
    doc,
    patchShapes(doc.shapes, ids, (s) => ({ x: s.x + sx, y: s.y + sy })),
  );
}

export function resizeBy(
  doc: EditorDoc,
  ids: readonly string[],
  dw: number,
  dh: number,
): EditorDoc {
  return commit(
    doc,
    patchShapes(doc.shapes, ids, (s) => ({ w: s.w + dw, h: s.h + dh })),
  );
}

export function removeShapes(doc: EditorDoc, ids: readonly string[]): EditorDoc {
  const gone = new Set(ids);
  if (!doc.shapes.some((s) => gone.has(s.id))) return doc;
  return commit(
    doc,
    doc.shapes.filter((s) => !gone.has(s.id)),
    [],
  );
}

/** Copies a metre down and right; a copy never takes the room its original stands for. */
export function duplicate(doc: EditorDoc, ids: readonly string[]): EditorDoc {
  const copies = doc.shapes
    .filter((s) => ids.includes(s.id))
    .map((s) => ({ ...s, id: newShapeId(), x: s.x + 10, y: s.y + 10, room_id: null }));
  if (copies.length === 0) return doc;
  return commit(
    doc,
    [...doc.shapes, ...copies],
    copies.map((s) => s.id),
  );
}

/** One step up (drawn later, on top) or down in the drawing order. */
export function reorder(doc: EditorDoc, id: string, direction: 1 | -1): EditorDoc {
  const index = doc.shapes.findIndex((s) => s.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= doc.shapes.length) return doc;
  const shapes = [...doc.shapes];
  const [shape] = shapes.splice(index, 1);
  if (!shape) return doc;
  shapes.splice(target, 0, shape);
  return commit(doc, shapes);
}

export type Alignment = "left" | "center" | "right" | "top" | "middle" | "bottom";

/** Lines the selected shapes up on the edge or centre of their common box. */
export function align(doc: EditorDoc, ids: readonly string[], to: Alignment): EditorDoc {
  const box = boundsOf(doc.shapes.filter((s) => ids.includes(s.id)));
  if (!box || ids.length < 2) return doc;
  const place = (s: PlanShape): Partial<PlanShape> => {
    switch (to) {
      case "left":
        return { x: box.x };
      case "center":
        return { x: snap(box.x + box.w / 2 - s.w / 2) };
      case "right":
        return { x: box.x + box.w - s.w };
      case "top":
        return { y: box.y };
      case "middle":
        return { y: snap(box.y + box.h / 2 - s.h / 2) };
      case "bottom":
        return { y: box.y + box.h - s.h };
    }
  };
  return commit(doc, patchShapes(doc.shapes, ids, place));
}

/** What a save would change compared with the stored plan (DSN-056 summary). */
export function changesSince(saved: readonly PlanShape[], now: readonly PlanShape[]) {
  const before = new Map(saved.map((s) => [s.id, s]));
  let added = 0;
  let changed = 0;
  for (const shape of now) {
    const old = before.get(shape.id);
    if (!old) added += 1;
    else if (JSON.stringify(old) !== JSON.stringify(shape)) changed += 1;
    before.delete(shape.id);
  }
  const order =
    added === 0 && before.size === 0 && changed === 0 && saved.some((s, i) => now[i]?.id !== s.id);
  return { added, changed: changed + (order ? 1 : 0), removed: before.size };
}

/** The sheet a save stores: everything drawn plus a two-metre margin, at least 20 × 10 m. */
export function sheetFor(shapes: readonly PlanShape[]): { width: number; height: number } {
  const box = boundsOf(shapes);
  return {
    width: Math.max(200, (box ? box.x + box.w : 0) + 20),
    height: Math.max(100, (box ? box.y + box.h : 0) + 20),
  };
}
