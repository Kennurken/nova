import { describe, expect, it } from "vitest";
import { ParticleField, linksOf, samplePoints } from "./field";

/** A filled 60 × 40 rectangle inside a 100 × 80 mask. */
function mask() {
  const alpha = new Uint8Array(100 * 80);
  for (let y = 20; y < 60; y += 1) for (let x = 20; x < 80; x += 1) alpha[y * 100 + x] = 255;
  return alpha;
}

function settled(count = 120) {
  const { points, step } = samplePoints(mask(), 100, 80, count);
  const field = new ParticleField(count);
  field.scatter(100, 80);
  field.shape(points, step);
  let steps = 0;
  while (field.tick() && steps < 2000) steps += 1;
  return { field, steps };
}

describe("samplePoints", () => {
  it("covers the filled part with about the asked number of points", () => {
    const { points, step } = samplePoints(mask(), 100, 80, 150);
    expect(points.length).toBeGreaterThan(110);
    expect(points.length).toBeLessThan(190);
    for (const p of points) {
      expect(p.x).toBeGreaterThan(20 - step);
      expect(p.x).toBeLessThan(80 + step);
    }
  });

  it("gives nothing for an empty mask", () => {
    expect(samplePoints(new Uint8Array(100), 10, 10, 50).points).toEqual([]);
  });
});

describe("linksOf", () => {
  it("joins neighbours only, each pair once", () => {
    const links = linksOf(
      [
        { x: 0, y: 0 },
        { x: 5, y: 0 },
        { x: 100, y: 0 },
      ],
      10,
    );
    expect(links).toEqual([[0, 1]]);
  });
});

describe("ParticleField", () => {
  it("gathers into the shape and comes to rest", () => {
    const { field, steps } = settled();
    expect(steps).toBeLessThan(400);
    for (let i = 0; i < field.count; i += 1) {
      expect(Math.abs((field.x[i] ?? 0) - (field.tx[i] ?? 0))).toBeLessThan(1);
    }
  });

  it("parts around the pointer and closes again once it leaves", () => {
    const { field } = settled();
    const near = () =>
      [...field.x].filter((x, i) => Math.hypot(x - 50, (field.y[i] ?? 0) - 40) < 12).length;
    const before = near();
    field.pointer = { x: 50, y: 40, radius: 30 };
    for (let i = 0; i < 120; i += 1) field.tick();
    expect(near()).toBeLessThan(before / 2);
    field.pointer = null;
    for (let i = 0; i < 400; i += 1) field.tick();
    // A dot on the circle's very edge may land on either side of it.
    expect(Math.abs(near() - before)).toBeLessThanOrEqual(2);
  });

  it("jumps straight into the shape when motion is reduced", () => {
    const { points, step } = samplePoints(mask(), 100, 80, 120);
    const field = new ParticleField(120);
    field.shape(points, step, true);
    expect(field.tick()).toBe(false);
  });
});
