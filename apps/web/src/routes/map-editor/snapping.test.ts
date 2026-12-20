import { describe, expect, it } from "vitest";
import { snapMove, snapResize } from "./snapping";

const room = { x: 100, y: 0, w: 90, h: 70 };

describe("editor snapping", () => {
  it("sticks to a neighbour's edge within the threshold and says where", () => {
    const moved = snapMove({ x: 192, y: 3, w: 90, h: 70 }, [room], 4);
    expect([moved.x, moved.y]).toEqual([190, 0]);
    expect(moved.guides.map((g) => [g.axis, g.at])).toEqual([
      ["x", 190],
      ["y", 0],
    ]);
  });

  it("aligns centres too, and falls back to the grid far from anything", () => {
    const centred = snapMove({ x: 113, y: 200, w: 60, h: 20 }, [room], 4);
    expect(centred.x).toBe(115); // its centre on the room's centre (145)
    const far = snapMove({ x: 512, y: 333, w: 60, h: 20 }, [room], 4);
    expect([far.x, far.y, far.guides]).toEqual([510, 335, []]);
  });

  it("keeps whole decimetres even snapped to an odd-sized neighbour's centre", () => {
    const odd = { x: 100, y: 0, w: 85, h: 70 }; // centre at 142.5, not a whole decimetre
    const centred = snapMove({ x: 110, y: 200, w: 60, h: 20 }, [odd], 4);
    expect(Number.isInteger(centred.x)).toBe(true);
    const resized = snapResize({ x: 0, y: 0, w: 141, h: 70 }, ["right"], [odd], 4);
    expect(Number.isInteger(resized.rect.w)).toBe(true);
  });

  it("moves freely while the modifier is held, never off the sheet", () => {
    expect(snapMove({ x: 192.4, y: 3.6, w: 90, h: 70 }, [room], 4, true)).toMatchObject({
      x: 192,
      y: 4,
    });
    expect(snapMove({ x: -12, y: -3, w: 10, h: 10 }, [], 4)).toMatchObject({ x: 0, y: 0 });
  });

  it("resizes only the dragged edges, snapping them", () => {
    const right = snapResize({ x: 0, y: 0, w: 97, h: 70 }, ["right"], [room], 4);
    expect(right.rect).toEqual({ x: 0, y: 0, w: 100, h: 70 });
    expect(right.guides).toHaveLength(1);
    const corner = snapResize({ x: 12, y: 8, w: 40, h: 40 }, ["left", "top"], [], 4);
    expect(corner.rect).toEqual({ x: 10, y: 10, w: 42, h: 38 });
  });
});
