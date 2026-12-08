import { describe, expect, it } from "vitest";
import {
  areaM2,
  autoLayout,
  boundsOf,
  intersects,
  metres,
  nextInDirection,
  numberSize,
  snap,
} from "./geometry";

const room = (name: string) => ({ id: `r-${name}`, building_id: "b", name });

describe("plan geometry", () => {
  it("snaps to half a metre and reports metres and square metres", () => {
    expect(snap(12)).toBe(10);
    expect(snap(13)).toBe(15);
    expect(areaM2({ w: 90, h: 70 })).toBe(63);
    expect(metres(45, "ru")).toBe("4,5");
    expect(metres(90, "en")).toBe("9");
  });

  it("finds bounds and overlaps", () => {
    expect(boundsOf([])).toBeNull();
    expect(
      boundsOf([
        { x: 10, y: 10, w: 10, h: 10 },
        { x: 40, y: 0, w: 5, h: 5 },
      ]),
    ).toEqual({ x: 10, y: 0, w: 35, h: 20 });
    expect(intersects({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 10, h: 10 })).toBe(false);
    expect(intersects({ x: 0, y: 0, w: 10, h: 10 }, { x: 9, y: 9, w: 10, h: 10 })).toBe(true);
  });

  it("lays out rooms in two rows along a corridor, each room linked once", () => {
    const plan = autoLayout([room("103"), room("101"), room("102")]);
    const places = plan.shapes.filter((s) => s.kind === "room");
    expect(places.map((s) => s.room_id)).toEqual(["r-101", "r-102", "r-103"]);
    for (const s of plan.shapes) {
      expect(s.x + s.w).toBeLessThanOrEqual(plan.width);
      expect(s.y + s.h).toBeLessThanOrEqual(plan.height);
    }
    // No two shapes overlap: a corridor between the rows, services at the ends.
    for (const a of plan.shapes)
      for (const b of plan.shapes) if (a !== b) expect(intersects(a, b)).toBe(false);
    // Same rooms, same ids: the map does not reshuffle.
    expect(autoLayout([room("101"), room("102"), room("103")]).shapes).toEqual(plan.shapes);
  });

  it("walks to the nearest place in the arrow's direction", () => {
    const a = { x: 0, y: 0, w: 10, h: 10 };
    const b = { x: 20, y: 0, w: 10, h: 10 };
    const c = { x: 0, y: 30, w: 10, h: 10 };
    const d = { x: 20, y: 30, w: 10, h: 10 };
    const all = [a, b, c, d];
    expect(nextInDirection(a, all, "right")).toBe(b);
    expect(nextInDirection(a, all, "down")).toBe(c);
    expect(nextInDirection(d, all, "left")).toBe(c);
    expect(nextInDirection(a, all, "left")).toBeNull();
  });

  it("keeps a long number inside its room", () => {
    expect(numberSize({ w: 90, h: 70 }, "101")).toBe(22);
    expect(numberSize({ w: 40, h: 70 }, "Ғ-1104А")).toBeLessThan(8);
  });
});
