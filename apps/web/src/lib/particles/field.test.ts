import { describe, expect, it } from "vitest";
import { ParticleField, TURN_TICKS, arrange, linksOf, samplePoints, type Shape } from "./field";

/** A filled 60 × 40 rectangle inside a 100 × 80 mask. */
function mask() {
  const alpha = new Uint8Array(100 * 80);
  for (let y = 20; y < 60; y += 1) for (let x = 20; x < 80; x += 1) alpha[y * 100 + x] = 255;
  return alpha;
}

function shapeOf(count: number): Shape {
  const { points, step } = samplePoints(mask(), 100, 80, count);
  const shape = arrange(points, step, count);
  if (!shape) throw new Error("the mask is not empty");
  return shape;
}

function settled(count = 120) {
  const shape = shapeOf(count);
  const field = new ParticleField(count, 100, 80);
  field.scatter();
  field.take(shape);
  let steps = 0;
  while (field.tick() && steps < 2000) steps += 1;
  return { field, shape, steps };
}

/** The farthest any dot is from its place in the shape, seen from the front. */
function farthest(field: ParticleField, shape: Shape) {
  return Math.max(
    ...[...field.x].map((x, i) =>
      Math.hypot(x - (shape.x[i] ?? 0), (field.y[i] ?? 0) - (shape.y[i] ?? 0)),
    ),
  );
}

const widthOf = (field: ParticleField) => Math.max(...field.x) - Math.min(...field.x);

/**
 * The figure now rests turned slightly, not flat (DF17 refresh): "at rest" is a small,
 * fixed, generous distance from the raw shape, not zero. This bound is loose on purpose
 * so a tweak to the resting angle does not make the test flaky.
 */
const RESTING_OFFSET = 15;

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
  it("gathers into the shape and comes to rest, turned by its resting tilt", () => {
    const { field, shape, steps } = settled();
    expect(steps).toBeLessThan(400);
    expect(farthest(field, shape)).toBeGreaterThan(0);
    expect(farthest(field, shape)).toBeLessThan(RESTING_OFFSET);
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
    const field = new ParticleField(120, 100, 80);
    field.take(shapeOf(120), true);
    expect(field.tick()).toBe(false);
  });
});

describe("turn", () => {
  it("goes edge-on, shows near and far dots, and ends back at its resting tilt", () => {
    const { field, shape } = settled();
    const front = widthOf(field);
    field.turn();
    let narrowest = front;
    let nearest = 1;
    let furthest = 1;
    for (let i = 0; i < TURN_TICKS; i += 1) {
      expect(field.turning).toBe(true);
      field.tick();
      narrowest = Math.min(narrowest, widthOf(field));
      nearest = Math.max(nearest, ...field.scale);
      furthest = Math.min(furthest, ...field.scale);
    }
    expect(field.turning).toBe(false);
    expect(narrowest).toBeLessThan(front * 0.3);
    expect(nearest).toBeGreaterThan(1.1);
    expect(furthest).toBeLessThan(0.9);
    // Back at the resting tilt, not flat: scale sits close to 1, not pinned to it.
    expect([...field.scale].every((scale) => Math.abs(scale - 1) < 0.1)).toBe(true);
    expect(farthest(field, shape)).toBeLessThan(RESTING_OFFSET);
  });

  it("changes the shape while edge-on and gathers into the new one", () => {
    const { field, shape } = settled();
    const next = { ...shape, y: shape.y.map((y) => y / 2) };
    field.turn(next);
    field.tick();
    expect(field.shape).toBe(shape);
    for (let i = 0; i < TURN_TICKS; i += 1) field.tick();
    expect(field.shape).toBe(next);
    expect(farthest(field, next)).toBeLessThan(6 + RESTING_OFFSET);
    for (let i = 0; i < 300; i += 1) field.tick();
    expect(farthest(field, next)).toBeLessThan(RESTING_OFFSET);
  });

  it("still parts around the pointer on the way round", () => {
    const still = settled().field;
    const pushed = settled().field;
    pushed.pointer = { x: 50, y: 40, radius: 30 };
    for (const field of [still, pushed]) {
      field.turn();
      for (let i = 0; i < TURN_TICKS / 2; i += 1) field.tick();
    }
    const near = (field: ParticleField) =>
      [...field.x].filter((x, i) => Math.hypot(x - 50, (field.y[i] ?? 0) - 40) < 12).length;
    expect(near(pushed)).toBeLessThan(near(still) / 2);
  });

  it("ignores a second press until the turn is over", () => {
    const { field } = settled();
    field.turn();
    for (let i = 0; i < TURN_TICKS - 1; i += 1) field.tick();
    field.turn();
    field.tick();
    expect(field.turning).toBe(false);
  });
});
