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

const STIFFNESS = 0.045;
const DAMPING = 0.86;
const PUSH = 5.5;
/** Below this speed and distance (px) every dot counts as home, and the loop may stop. */
const REST = 0.06;

export class ParticleField {
  readonly count: number;
  readonly x: Float32Array;
  readonly y: Float32Array;
  /** Where each dot belongs. */
  readonly tx: Float32Array;
  readonly ty: Float32Array;
  links: [number, number][] = [];
  /** Distance between neighbours in the current shape. */
  step = 1;
  pointer: (Point & { radius: number }) | null = null;

  private readonly vx: Float32Array;
  private readonly vy: Float32Array;

  constructor(count: number) {
    this.count = count;
    this.x = new Float32Array(count);
    this.y = new Float32Array(count);
    this.tx = new Float32Array(count);
    this.ty = new Float32Array(count);
    this.vx = new Float32Array(count);
    this.vy = new Float32Array(count);
  }

  /** Dots thrown anywhere over the panel, the start of the first gathering. */
  scatter(width: number, height: number) {
    const random = noise(this.count);
    for (let i = 0; i < this.count; i += 1) {
      this.x[i] = random() * width;
      this.y[i] = random() * height;
      this.vx[i] = 0;
      this.vy[i] = 0;
    }
  }

  /** A new shape. Dots keep their place and speed and travel to it; `jump` puts them there. */
  shape(points: readonly Point[], step: number, jump = false) {
    if (points.length === 0) return;
    this.step = step;
    const placed: Point[] = [];
    for (let i = 0; i < this.count; i += 1) {
      // Both lists run left to right, so dots stream along the word instead of crossing it.
      const point = points[Math.floor((i * points.length) / this.count)];
      if (!point) continue;
      placed.push(point);
      this.tx[i] = point.x;
      this.ty[i] = point.y;
      if (jump) {
        this.x[i] = point.x;
        this.y[i] = point.y;
        this.vx[i] = 0;
        this.vy[i] = 0;
      }
    }
    this.links = linksOf(placed, step * 1.9);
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
    const { x, y, vx, vy, tx, ty, pointer } = this;
    let moving = false;
    for (let i = 0; i < this.count; i += 1) {
      const px = x[i] ?? 0;
      const py = y[i] ?? 0;
      const homeX = (tx[i] ?? 0) - px;
      const homeY = (ty[i] ?? 0) - py;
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
    return moving;
  }
}
