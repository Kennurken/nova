/**
 * Dots that hold a shape (DF16), no library: each dot is on a spring to its place in a
 * letter or a word and is pushed away by the pointer. Plain arrays and no DOM, so the
 * physics is tested without a canvas; `ui/ParticleStage.tsx` draws it.
 */

export interface Point {
  x: number;
  y: number;
}

/** A deterministic 0–1 sequence, so the same letter always gets the same dots. */
function noise(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/**
 * At most about `max` points spread evenly over the filled pixels of `alpha` (one byte per
 * pixel), left to right, slightly off the grid. `step` is the distance between neighbours.
 */
export function samplePoints(
  alpha: ArrayLike<number>,
  width: number,
  height: number,
  max: number,
): { points: Point[]; step: number } {
  let filled = 0;
  for (let i = 0; i < width * height; i += 1) if ((alpha[i] ?? 0) > 127) filled += 1;
  const step = Math.max(2, Math.sqrt(filled / Math.max(max, 1)));
  const random = noise(width * 31 + height);
  const points: Point[] = [];
  for (let x = step / 2; x < width; x += step) {
    for (let y = step / 2; y < height; y += step) {
      if ((alpha[Math.floor(y) * width + Math.floor(x)] ?? 0) <= 127) continue;
      points.push({
        x: x + (random() - 0.5) * step * 0.5,
        y: y + (random() - 0.5) * step * 0.5,
      });
    }
  }
  return { points, step };
}

/** Pairs of neighbouring points, each point joined to at most `perPoint` later ones. */
export function linksOf(points: readonly Point[], reach: number, perPoint = 2): [number, number][] {
  const cells = new Map<string, number[]>();
  const cell = (v: number) => Math.floor(v / reach);
  points.forEach((p, i) => {
    const key = `${cell(p.x)},${cell(p.y)}`;
    const list = cells.get(key);
    if (list) list.push(i);
    else cells.set(key, [i]);
  });
  const links: [number, number][] = [];
  points.forEach((p, i) => {
    const near: { j: number; d: number }[] = [];
    for (let cx = cell(p.x) - 1; cx <= cell(p.x) + 1; cx += 1)
      for (let cy = cell(p.y) - 1; cy <= cell(p.y) + 1; cy += 1)
        for (const j of cells.get(`${cx},${cy}`) ?? []) {
          const q = points[j];
          if (!q || j <= i) continue;
          const d = Math.hypot(q.x - p.x, q.y - p.y);
          if (d > 0.5 && d <= reach) near.push({ j, d });
        }
    near.sort((a, b) => a.d - b.d);
    for (const { j } of near.slice(0, perPoint)) links.push([i, j]);
  });
  return links;
}

/** Every dot's place in one letter or word, ready to be taken by a field of the same size. */
export interface Shape {
  x: Float32Array;
  y: Float32Array;
  links: [number, number][];
  /** Distance between neighbours. */
  step: number;
}

/** Deals `count` dots over the points. The slow part of a word change, so it is done ahead. */
export function arrange(points: readonly Point[], step: number, count: number): Shape | null {
  if (points.length === 0) return null;
  const x = new Float32Array(count);
  const y = new Float32Array(count);
  const placed: Point[] = [];
  for (let i = 0; i < count; i += 1) {
    // Both lists run left to right, so dots stream along the word instead of crossing it.
    const point = points[Math.floor((i * points.length) / count)];
    if (!point) continue;
    placed.push(point);
    x[i] = point.x;
    y[i] = point.y;
  }
  return { x, y, links: linksOf(placed, step * 1.9), step };
}

const STIFFNESS = 0.045;
const DAMPING = 0.86;
const PUSH = 5.5;
/** Below this speed and distance (px) every dot counts as home, and the loop may stop. */
const REST = 0.06;
/** A full turn in 60 Hz steps: 2.5 s. */
export const TURN_TICKS = 150;

/**
 * How far the figure rests from facing the reader (DF17 refresh, Ken 2026-12-18): enough
 * to read as turned toward the copy beside it, not merely flat. A positive angle brings
 * the left edge forward and lets the right edge recede, so the figure faces left.
 */
const REST_ANGLE = Math.PI / 12;

export class ParticleField {
  readonly count: number;
  /** Where each dot is on screen. */
  readonly x: Float32Array;
  readonly y: Float32Array;
  /** Nearness: 1 in the plane of the panel, less behind it, more in front. */
  readonly scale: Float32Array;
  shape: Shape | null = null;
  pointer: (Point & { radius: number }) | null = null;

  private readonly vx: Float32Array;
  private readonly vy: Float32Array;
  /** Where each dot belongs on screen at the current angle. */
  private readonly hx: Float32Array;
  private readonly hy: Float32Array;
  /** -1 to 1: the dot's place in the thickness the figure has while it turns. */
  private readonly depth: Float32Array;
  private readonly width: number;
  private readonly height: number;
  /** Steps into the turn, or null when the figure faces the reader. */
  private turned: number | null = null;
  private upcoming: Shape | null = null;

  constructor(count: number, width: number, height: number) {
    this.count = count;
    this.width = width;
    this.height = height;
    this.x = new Float32Array(count);
    this.y = new Float32Array(count);
    this.scale = new Float32Array(count).fill(1);
    this.vx = new Float32Array(count);
    this.vy = new Float32Array(count);
    this.hx = new Float32Array(count);
    this.hy = new Float32Array(count);
    const random = noise(count + 7);
    this.depth = Float32Array.from({ length: count }, () => random() * 2 - 1);
  }

  get turning(): boolean {
    return this.turned !== null;
  }

  /** Dots thrown anywhere over the panel, the start of the first gathering. */
  scatter() {
    const random = noise(this.count);
    for (let i = 0; i < this.count; i += 1) {
      this.x[i] = random() * this.width;
      this.y[i] = random() * this.height;
      this.vx[i] = 0;
      this.vy[i] = 0;
    }
  }

  /** A new shape. Dots keep their place and speed and travel to it; `jump` puts them there. */
  take(shape: Shape, jump = false) {
    this.shape = shape;
    if (jump) {
      this.turned = null;
      this.upcoming = null;
    }
    this.project(false);
    if (!jump) return;
    this.x.set(this.hx);
    this.y.set(this.hy);
    this.vx.fill(0);
    this.vy.fill(0);
  }

  /**
   * One 360° turn around the vertical axis. With `next`, the dots fly apart as it starts and
   * gather into `next` from the quarter turn on, where the figure is edge-on and unreadable.
   */
  turn(next: Shape | null = null) {
    if (this.turned !== null || !this.shape) return;
    this.turned = 0;
    this.upcoming = next;
    if (next) this.loosen(Math.min(12, this.height * 0.03));
  }

  /** A push outwards from a point: a press or a tap. */
  burst(at: Point, radius: number, power = 14) {
    for (let i = 0; i < this.count; i += 1) {
      const dx = (this.x[i] ?? 0) - at.x;
      const dy = (this.y[i] ?? 0) - at.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d > radius) continue;
      const force = (1 - d / radius) * power;
      this.vx[i] = (this.vx[i] ?? 0) + (dx / d) * force;
      this.vy[i] = (this.vy[i] ?? 0) + (dy / d) * force;
    }
  }

  /** One 60 Hz step. Returns false once everything is at rest. */
  tick(): boolean {
    let moving = false;
    if (this.turned !== null) {
      moving = true;
      this.turned += 1;
      if (this.upcoming && this.angle() >= Math.PI / 2) {
        const next = this.upcoming;
        this.upcoming = null;
        this.take(next);
      }
      if (this.turned >= TURN_TICKS) this.turned = null;
      this.project(true);
    }
    const { x, y, vx, vy, hx, hy, pointer } = this;
    for (let i = 0; i < this.count; i += 1) {
      const px = x[i] ?? 0;
      const py = y[i] ?? 0;
      const homeX = (hx[i] ?? 0) - px;
      const homeY = (hy[i] ?? 0) - py;
      // Slightly different springs: the shape closes like a crowd, not like one sheet.
      const stiffness = STIFFNESS * (0.7 + ((i * 7) % 10) * 0.06);
      let ax = homeX * stiffness;
      let ay = homeY * stiffness;
      if (pointer) {
        const dx = px - pointer.x;
        const dy = py - pointer.y;
        const d = Math.hypot(dx, dy);
        if (d < pointer.radius) {
          const force = (1 - d / pointer.radius) ** 2 * PUSH;
          ax += (dx / (d || 1)) * force;
          ay += (dy / (d || 1)) * force;
        }
      }
      const nvx = ((vx[i] ?? 0) + ax) * DAMPING;
      const nvy = ((vy[i] ?? 0) + ay) * DAMPING;
      vx[i] = nvx;
      vy[i] = nvy;
      x[i] = px + nvx;
      y[i] = py + nvy;
      if (
        Math.abs(nvx) > REST ||
        Math.abs(nvy) > REST ||
        Math.abs(homeX) > 0.5 ||
        Math.abs(homeY) > 0.5
      )
        moving = true;
    }
    // The last fraction of a pixel, so a resting figure is drawn the same every time.
    if (!moving && !pointer) {
      x.set(hx);
      y.set(hy);
      vx.fill(0);
      vy.fill(0);
    }
    return moving;
  }

  /** Slow at both ends; a sine keeps the fastest moment readable as a turn. */
  private angle(): number {
    if (this.turned === null) return 0;
    return Math.PI * (1 - Math.cos((Math.PI * this.turned) / TURN_TICKS));
  }

  /**
   * Homes on screen at the current angle, in perspective. `carry` moves the dots along with
   * their homes, so the springs only ever answer the pointer and a word change, and the
   * figure turns without smearing.
   */
  private project(carry: boolean) {
    const { shape, x, y, hx, hy, scale, depth, width, height } = this;
    if (!shape) return;
    // The turn's own progress stays 0 at rest (the swap threshold below reads it
    // unchanged); the rendered angle adds the figure's resting tilt on top of it.
    const angle = this.angle() + REST_ANGLE;
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    // A sliver of thickness remains even at rest, from the resting tilt alone.
    const thickness = Math.sin(angle / 2) * Math.min(width, height) * 0.07;
    const focal = width * 1.2;
    for (let i = 0; i < this.count; i += 1) {
      const fromAxis = (shape.x[i] ?? 0) - width / 2;
      const z = (depth[i] ?? 0) * thickness;
      const near = focal / (focal + fromAxis * sin + z * cos);
      const nx = width / 2 + (fromAxis * cos - z * sin) * near;
      const ny = height / 2 + ((shape.y[i] ?? 0) - height / 2) * near;
      if (carry) {
        x[i] = (x[i] ?? 0) + nx - (hx[i] ?? 0);
        y[i] = (y[i] ?? 0) + ny - (hy[i] ?? 0);
      }
      hx[i] = nx;
      hy[i] = ny;
      scale[i] = near;
    }
  }

  /** A kick in a different direction for every dot. */
  private loosen(power: number) {
    const random = noise(this.count + 13);
    for (let i = 0; i < this.count; i += 1) {
      const direction = random() * Math.PI * 2;
      const force = power * (0.3 + random() * 0.7);
      this.vx[i] = (this.vx[i] ?? 0) + Math.cos(direction) * force;
      this.vy[i] = (this.vy[i] ?? 0) + Math.sin(direction) * force;
    }
  }
}
