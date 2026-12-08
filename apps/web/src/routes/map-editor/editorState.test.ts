import type { PlanShape } from "@nova/api-client";
import { describe, expect, it } from "vitest";
import {
  HISTORY_LIMIT,
  addShape,
  align,
  changesSince,
  createDoc,
  duplicate,
  linkRoom,
  makeShape,
  moveBy,
  redo,
  removeShapes,
  reorder,
  resizeBy,
  select,
  sheetFor,
  undo,
} from "./editorState";

const shape = (id: string, x: number, y: number, extra: Partial<PlanShape> = {}): PlanShape => ({
  id,
  kind: "room",
  x,
  y,
  w: 90,
  h: 70,
  room_id: null,
  label: null,
  ...extra,
});

describe("map editor document", () => {
  it("undoes and redoes, and a new change drops the redo stack", () => {
    let doc = createDoc([shape("a", 0, 0)]);
    doc = moveBy(doc, ["a"], 10, 0);
    doc = moveBy(doc, ["a"], 10, 0);
    expect(doc.shapes[0]?.x).toBe(20);
    doc = undo(doc);
    expect(doc.shapes[0]?.x).toBe(10);
    doc = redo(doc);
    expect(doc.shapes[0]?.x).toBe(20);
    doc = undo(moveBy(undo(doc), ["a"], 0, 5));
    expect(doc.future).toHaveLength(1);
    expect(redo(redo(doc)).shapes[0]?.y).toBe(5);
  });

  it("100 steps there and back give the same plan (DSN-055), history capped", () => {
    const start = createDoc([shape("a", 0, 0), shape("b", 100, 0)]);
    let doc = start;
    for (let i = 0; i < 100; i++) doc = moveBy(doc, [i % 2 ? "a" : "b"], 5, 5);
    for (let i = 0; i < 100; i++) doc = undo(doc);
    expect(JSON.stringify(doc.shapes)).toBe(JSON.stringify(start.shapes));
    for (let i = 0; i < HISTORY_LIMIT + 50; i++) doc = moveBy(doc, ["a"], 5, 0);
    expect(doc.past).toHaveLength(HISTORY_LIMIT);
  });

  it("keeps shapes on the sheet and at least half a metre big", () => {
    let doc = createDoc([shape("a", 10, 10), shape("b", 50, 40)]);
    doc = moveBy(doc, ["a", "b"], -100, -100);
    // The group stops together at the edge: b keeps its offset from a.
    expect(doc.shapes.map((s) => [s.x, s.y])).toEqual([
      [0, 0],
      [40, 30],
    ]);
    doc = resizeBy(doc, ["a"], -500, -500);
    expect([doc.shapes[0]?.w, doc.shapes[0]?.h]).toEqual([5, 5]);
  });

  it("selects, adds to and toggles the selection", () => {
    let doc = createDoc([shape("a", 0, 0), shape("b", 100, 0)]);
    doc = select(doc, ["a"]);
    doc = select(doc, ["b"], true);
    expect(doc.selection).toEqual(["a", "b"]);
    doc = select(doc, ["a"], true);
    expect(doc.selection).toEqual(["b"]);
    expect(removeShapes(doc, ["b"]).selection).toEqual([]);
  });

  it("links a room to one shape only and never copies the link", () => {
    let doc = createDoc([shape("a", 0, 0, { room_id: "r1" }), shape("b", 100, 0)]);
    doc = linkRoom(doc, "b", "r1");
    expect(doc.shapes.map((s) => s.room_id)).toEqual([null, "r1"]);
    doc = duplicate(doc, ["b"]);
    expect(doc.shapes).toHaveLength(3);
    expect(doc.shapes[2]?.room_id).toBeNull();
    expect(doc.selection).toEqual([doc.shapes[2]?.id]);
    // A corridor cannot stand for a room.
    const corridor = linkRoom(createDoc([shape("c", 0, 0, { kind: "corridor" })]), "c", "r9");
    expect(corridor.shapes[0]?.room_id).toBeNull();
  });

  it("creates snapped shapes at a point or over a dragged rectangle", () => {
    const centred = makeShape("room", { x: 102, y: 63 });
    expect([centred.x, centred.y, centred.w, centred.h]).toEqual([55, 30, 90, 70]);
    const drawn = makeShape("hall", { x: 12, y: 8, w: 183, h: 92 });
    expect([drawn.x, drawn.y, drawn.w, drawn.h]).toEqual([10, 10, 185, 90]);
    const doc = addShape(createDoc([]), drawn);
    expect(doc.selection).toEqual([drawn.id]);
  });

  it("reorders, aligns and summarises changes since the save", () => {
    const saved = [shape("a", 0, 0), shape("b", 100, 20, { h: 40 })];
    let doc = createDoc(saved);
    doc = reorder(doc, "a", 1);
    expect(doc.shapes.map((s) => s.id)).toEqual(["b", "a"]);
    expect(changesSince(saved, doc.shapes)).toEqual({ added: 0, changed: 1, removed: 0 });
    doc = align(createDoc(saved), ["a", "b"], "bottom");
    expect(doc.shapes.map((s) => s.y + s.h)).toEqual([70, 70]);
    doc = removeShapes(addShape(doc, shape("c", 300, 0)), ["a"]);
    expect(changesSince(saved, doc.shapes)).toEqual({ added: 1, changed: 1, removed: 1 });
  });

  it("stores a sheet around the drawing with a margin", () => {
    expect(sheetFor([shape("a", 400, 100)])).toEqual({ width: 510, height: 190 });
    expect(sheetFor([])).toEqual({ width: 200, height: 100 });
  });
});
