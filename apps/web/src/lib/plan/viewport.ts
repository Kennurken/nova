/**
 * Pan and zoom for a floor plan (FE8, U5), no library. The view is "which plan point
 * sits in the middle of the panel, at how many pixels per decimetre"; the plan's group
 * gets one `transform` per frame straight from here, so React never re-renders while a
 * finger moves.
 *
 * Feel (apple-design): the plan stays glued to the finger from where it was grabbed;
 * a flick carries on with the finger's speed and slows down (Apple's projection of the
 * release velocity); past the edge the plan resists instead of stopping dead; every
 * animation starts from what is on screen, so a new touch takes over mid-flight. Under
 * reduced motion every jump is instant and nothing coasts.
 */

import { clamp, type Rect } from "./geometry";

export interface View {
  /** Plan point (decimetres) in the middle of the panel. */
  cx: number;
  cy: number;
  /** Pixels per decimetre. */
  k: number;
}

export interface Matrix {
  x: number;
  y: number;
  k: number;
}

export interface ViewportOptions {
  /** Puts the view on screen: `translate(x y) scale(k)` on the plan's group. Can be set later with `setRenderer`. */
  apply?: (matrix: Matrix) => void;
  /** True when the person asked for less motion; read on every animation. */
  reduced: () => boolean;
  /**
   * What a plain wheel does. `"pan"` moves the plan and hands the wheel to the page once
   * the plan can go no further (the map); `"hold"` never lets the page scroll (the
   * editor). Without it only Ctrl/⌘ + wheel or a pinch does anything.
   */
  wheel?: "pan" | "hold";
  /** Whether a press may start panning; by default any press does. */
  canPan?: (event: PointerEvent) => boolean;
  /** Open every floor whole, even in a tall panel (the editor). */
  alwaysFit?: boolean;
  /** No edge to hold the plan near the panel: it can be dragged anywhere (the editor, building from scratch). */
  freePan?: boolean;
}

/** Apple's projection: where a flick at `velocity` px/ms comes to rest, in px. */
export function project(velocity: number, deceleration = 0.998): number {
  return velocity * (deceleration / (1 - deceleration));
}

/** Progressive resistance past an edge: the further out, the less the plan follows. */
export function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  if (dimension <= 0) return 0;
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

const easeOut = (t: number) => 1 - (1 - t) ** 4;
/** Initial speed of `easeOut`, in "distances per duration": its derivative at 0. */
const EASE_START_SPEED = 4;

const PAN_THRESHOLD = 4;
/**
 * The plan moves freely: any part of it can be brought to the middle of the panel. At
 * rest at least this many screen pixels of it stay in view, so it is never lost.
 */
const KEEP_IN_VIEW = 120;
/** A wheel step this long is a mouse notch, not a trackpad: it glides instead of jumping. */
const WHEEL_NOTCH = 40;
const FIT_PADDING = 24;

interface Tween {
  from: View;
  to: View;
  start: number;
  duration: number;
  /** Zoom about a screen point: that point keeps its plan point the whole way. */
  pivot: { sx: number; sy: number; px: number; py: number } | null;
}

type Listener = (view: View) => void;

export class PlanViewport {
  private width = 0;
  private height = 0;
  private content: Rect = { x: 0, y: 0, w: 1, h: 1 };
  private current: View = { cx: 0, cy: 0, k: 1 };
  private tween: Tween | null = null;
  private frame = 0;
  private listeners = new Set<Listener>();
  private pointers = new Map<number, { x: number; y: number }>();
  private gesture: {
    kind: "pan" | "pinch";
    view: View;
    startX: number;
    startY: number;
    dist: number;
    moved: boolean;
    history: { x: number; y: number; t: number }[];
  } | null = null;
  private suppressClick = false;
  private wheelSettle: ReturnType<typeof setTimeout> | null = null;

  private apply: (matrix: Matrix) => void;
  /** Pixels at the bottom of the panel hidden under something (a phone's sheet). */
  private insetBottom = 0;

  constructor(private options: ViewportOptions) {
    this.apply = options.apply ?? (() => {});
  }

  /** Replaces the "may this press pan?" rule (the editor's tool changes it). */
  setCanPan(rule: (event: PointerEvent) => boolean) {
    this.options.canPan = rule;
  }

  /** Where the view goes on screen; called from an effect once the elements exist. Draws at once. */
  setRenderer(apply: (matrix: Matrix) => void) {
    this.apply = apply;
    apply(this.toMatrix());
  }

  get view(): View {
    return this.current;
  }

  get fitScale(): number {
    const w = Math.max(this.width - FIT_PADDING * 2, 1);
    const h = Math.max(this.height - FIT_PADDING * 2, 1);
    return Math.min(w / this.content.w, h / this.content.h);
  }

  get minScale(): number {
    // Free pan (the editor, building from scratch): zoom out far enough to fly
    // across open ground fast, not just a little past "the whole floor".
    return this.fitScale * (this.options.freePan ? 0.05 : 0.6);
  }

  get maxScale(): number {
    return Math.max(this.fitScale * 6, 3);
  }

  /** Zoom relative to "the whole floor fits", 1 = fitted. */
  get zoom(): number {
    return this.current.k / this.fitScale;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The panel's size in CSS pixels; keeps the plan where it was relative to the fit. */
  setSize(width: number, height: number) {
    if (width === this.width && height === this.height) return;
    const firstTime = this.width === 0;
    const zoom = firstTime ? 1 : this.zoom;
    this.width = width;
    this.height = height;
    this.set(firstTime ? this.openingView() : { ...this.current, k: this.fitScale * zoom });
  }

  /** What there is to look at; `refit` jumps to the whole of it. */
  setContent(rect: Rect, refit = true) {
    this.content = { ...rect, w: Math.max(rect.w, 1), h: Math.max(rect.h, 1) };
    if (refit) this.set(this.openingView());
  }

  fitView(): View {
    return {
      cx: this.content.x + this.content.w / 2,
      cy: this.content.y + this.content.h / 2,
      k: this.fitScale,
    };
  }

  /**
   * Where a floor opens. A wide panel shows the whole floor; a tall narrow one (a phone)
   * would shrink a long corridor to a thread, so it opens filling the panel's height,
   * at most 2.5 times "whole floor", and the rest is a swipe away.
   */
  openingView(): View {
    const fit = this.fitView();
    if (this.options.alwaysFit || this.width >= this.height) return fit;
    const byHeight = Math.max(this.height - FIT_PADDING * 2, 1) / this.content.h;
    return { ...fit, k: Math.max(fit.k, Math.min(byHeight * 0.85, fit.k * 2.5)) };
  }

  toMatrix(view: View = this.current): Matrix {
    return {
      x: this.width / 2 - view.cx * view.k,
      y: this.height / 2 - view.cy * view.k,
      k: view.k,
    };
  }

  /** Screen point (relative to the panel) to plan point. */
  toPlan(sx: number, sy: number, view: View = this.current) {
    return {
      x: view.cx + (sx - this.width / 2) / view.k,
      y: view.cy + (sy - this.height / 2) / view.k,
    };
  }

  /** The view moved back inside its limits: scale within range, plan not lost off-panel. */
  clampView(view: View): View {
    const k = clamp(view.k, this.minScale, this.maxScale);
    return { k, cx: this.clampAxis(view.cx, k, "x"), cy: this.clampAxis(view.cy, k, "y") };
  }

  /**
   * Limits of the view's centre. Vertically they hold for the part of the panel that is
   * not covered, so a floor can be moved up from under a sheet.
   */
  private limits(k: number, axis: "x" | "y") {
    if (this.options.freePan) return { min: -Infinity, max: Infinity };
    const start = axis === "x" ? this.content.x : this.content.y;
    const size = axis === "x" ? this.content.w : this.content.h;
    const inset = axis === "y" ? Math.min(this.insetBottom, this.height * 0.8) : 0;
    const half = ((axis === "x" ? this.width : this.height) - inset) / 2 / k;
    // The panel's centre sits this far below the centre of its visible part.
    const shift = inset / 2 / k;
    // A short plan, or a low panel, keeps at least half of the smaller one in view.
    const keep = Math.min(KEEP_IN_VIEW / k, size / 2, half);
    return { min: start + keep - half + shift, max: start + size - keep + half + shift };
  }

  /** Something now covers the bottom `pixels` of the panel; the view settles around it. */
  setBottomInset(pixels: number) {
    if (pixels === this.insetBottom) return;
    this.insetBottom = Math.max(0, pixels);
    this.animateTo(this.tween?.to ?? this.current, 240);
  }

  private clampAxis(value: number, k: number, axis: "x" | "y") {
    const { min, max } = this.limits(k, axis);
    return clamp(value, min, max);
  }

  /** Whether a wheel step would still move the plan, or it already rests at that edge. */
  private canMove(dx: number, dy: number): boolean {
    const base = this.tween?.to ?? this.current;
    const next = this.clampView({ ...base, cx: base.cx + dx / base.k, cy: base.cy + dy / base.k });
    return Math.abs(next.cx - base.cx) * base.k > 0.5 || Math.abs(next.cy - base.cy) * base.k > 0.5;
  }

  /** The part of the plan the panel shows now, in plan units (the overview's frame). */
  get visible(): Rect {
    const { cx, cy, k } = this.current;
    return {
      x: cx - this.width / 2 / k,
      y: cy - this.height / 2 / k,
      w: this.width / k,
      h: this.height / k,
    };
  }

  /** Put a plan point in the middle of the panel at the current scale. */
  lookAt(x: number, y: number, animate = true) {
    const target = { k: this.current.k, cx: x, cy: y };
    if (animate) this.animateTo(target, 240);
    else this.set(target);
  }

  /** Past the limits, follow with resistance (during a drag only). */
  private resist(view: View): View {
    const out = { ...view };
    for (const axis of ["x", "y"] as const) {
      const key = axis === "x" ? "cx" : "cy";
      const { min, max } = this.limits(view.k, axis);
      const dimension = (axis === "x" ? this.width : this.height) / view.k;
      const value = view[key];
      if (value < min) out[key] = min - rubberband(min - value, dimension);
      else if (value > max) out[key] = max + rubberband(value - max, dimension);
    }
    return out;
  }

  /** Jump, no animation. Cancels a running one. */
  set(view: View) {
    this.stop();
    this.render(this.clampView(view));
  }

  private render(view: View) {
    this.current = view;
    this.apply(this.toMatrix(view));
    for (const listener of this.listeners) listener(view);
  }

  stop() {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.tween = null;
  }

  /**
   * Animate to `target` from whatever is on screen now. `duration` in ms; under reduced
   * motion, or without `requestAnimationFrame`, it jumps.
   */
  animateTo(target: View, duration = 320, pivot: { sx: number; sy: number } | null = null) {
    const to = this.clampView(target);
    if (this.options.reduced() || typeof requestAnimationFrame !== "function" || duration <= 0) {
      this.set(to);
      return;
    }
    this.stop();
    const from = this.current;
    const plan = pivot ? this.toPlan(pivot.sx, pivot.sy, from) : null;
    this.tween = {
      from,
      to,
      start: performance.now(),
      duration,
      pivot: pivot && plan ? { ...pivot, px: plan.x, py: plan.y } : null,
    };
    const step = (now: number) => {
      const tween = this.tween;
      if (!tween) return;
      const t = Math.min(1, (now - tween.start) / tween.duration);
      const e = easeOut(t);
      // Scale moves geometrically, so each step of zoom looks the same size.
      const k = tween.from.k * (tween.to.k / tween.from.k) ** e;
      let cx = tween.from.cx + (tween.to.cx - tween.from.cx) * e;
      let cy = tween.from.cy + (tween.to.cy - tween.from.cy) * e;
      if (tween.pivot && t < 1) {
        cx = tween.pivot.px - (tween.pivot.sx - this.width / 2) / k;
        cy = tween.pivot.py - (tween.pivot.sy - this.height / 2) / k;
      }
      this.render(t < 1 ? { k, cx, cy } : tween.to);
      this.frame = t < 1 ? requestAnimationFrame(step) : 0;
      if (t >= 1) this.tween = null;
    };
    this.frame = requestAnimationFrame(step);
  }

  /** Zoom by `factor` about a panel point (its centre by default). */
  zoomBy(factor: number, sx = this.width / 2, sy = this.height / 2, animate = true) {
    const base = this.tween?.to ?? this.current;
    const k = clamp(base.k * factor, this.minScale, this.maxScale);
    const plan = this.toPlan(sx, sy, base);
    const target = {
      k,
      cx: plan.x - (sx - this.width / 2) / k,
      cy: plan.y - (sy - this.height / 2) / k,
    };
    if (animate) this.animateTo(target, 240, { sx, sy });
    else this.set(target);
  }

  fit(animate = true) {
    if (animate) this.animateTo(this.fitView(), 320);
    else this.set(this.fitView());
  }

  /** Bring `rect` to the middle, zoomed so it is comfortably big but the floor around it shows. */
  centerOn(rect: Rect, animate = true, bottomInset = this.insetBottom) {
    // Close enough to read the room, never a jump into it: at most 1.6 times "whole
    // floor", and never further out than now.
    const roomy = Math.min(
      (this.width * 0.34) / Math.max(rect.w, 1),
      (Math.max(this.height - bottomInset, 1) * 0.34) / Math.max(rect.h, 1),
    );
    const k = clamp(
      Math.max(this.current.k, Math.min(roomy, this.fitScale * 1.6)),
      this.minScale,
      this.maxScale,
    );
    // A sheet over the bottom of the panel: centre in the part that is still visible.
    const target = { k, cx: rect.x + rect.w / 2, cy: rect.y + rect.h / 2 + bottomInset / 2 / k };
    if (animate) this.animateTo(target, 320);
    else this.set(target);
  }

  /** Whether `rect` is wholly on screen above `bottomInset` pixels. */
  shows(rect: Rect, bottomInset = this.insetBottom): boolean {
    const m = this.toMatrix();
    const left = m.x + rect.x * m.k;
    const top = m.y + rect.y * m.k;
    return (
      left >= 0 &&
      top >= 0 &&
      left + rect.w * m.k <= this.width &&
      top + rect.h * m.k <= this.height - bottomInset
    );
  }

  /** Move by a screen-pixel delta (keyboard arrows, wheel). */
  panBy(dx: number, dy: number, animate = false) {
    const base = this.tween?.to ?? this.current;
    const target = { ...base, cx: base.cx - dx / base.k, cy: base.cy - dy / base.k };
    if (animate) this.animateTo(target, 200);
    else this.set(target);
  }

  // --- pointers -------------------------------------------------------------------

  /** Wires mouse, touch, pen and wheel on `element`; returns the cleanup. */
  attach(element: HTMLElement | SVGElement): () => void {
    const local = (event: { clientX: number; clientY: number }) => {
      const box = element.getBoundingClientRect();
      return { x: event.clientX - box.left, y: event.clientY - box.top };
    };

    const startGesture = () => {
      const points = [...this.pointers.values()];
      this.stop();
      const first = points[0];
      if (!first) {
        this.gesture = null;
        return;
      }
      const second = points[1];
      const mid = second ? { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 } : first;
      this.gesture = {
        kind: second ? "pinch" : "pan",
        view: this.current,
        startX: mid.x,
        startY: mid.y,
        dist: second ? Math.hypot(second.x - first.x, second.y - first.y) : 0,
        moved: this.gesture?.moved ?? false,
        history: [{ x: mid.x, y: mid.y, t: performance.now() }],
      };
    };

    const onDown = (event: PointerEvent) => {
      if (event.pointerType === "mouse" && event.button !== 0 && event.button !== 1) return;
      if (this.pointers.size === 0 && this.options.canPan && !this.options.canPan(event)) return;
      this.pointers.set(event.pointerId, local(event));
      if (this.pointers.size > 2) return;
      startGesture();
      if (this.pointers.size === 2) {
        for (const id of this.pointers.keys()) element.setPointerCapture?.(id);
      }
    };

    const onMove = (event: PointerEvent) => {
      if (!this.pointers.has(event.pointerId) || !this.gesture) return;
      this.pointers.set(event.pointerId, local(event));
      const points = [...this.pointers.values()];
      const g = this.gesture;
      const [a, b] = points;
      if (!a) return;
      const mid = b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a;
      if (!g.moved) {
        if (Math.hypot(mid.x - g.startX, mid.y - g.startY) < PAN_THRESHOLD && g.kind === "pan")
          return;
        g.moved = true;
        element.setPointerCapture?.(event.pointerId);
      }
      event.preventDefault();
      const now = performance.now();
      g.history.push({ x: mid.x, y: mid.y, t: now });
      while (g.history.length > 2 && now - (g.history[0]?.t ?? now) > 100) g.history.shift();

      let k = g.view.k;
      if (g.kind === "pinch" && b && g.dist > 0) {
        const raw = g.view.k * (Math.hypot(b.x - a.x, b.y - a.y) / g.dist);
        // Soft limits for scale too: past them the pinch gets heavier, then springs back.
        const over =
          raw > this.maxScale ? raw / this.maxScale : raw < this.minScale ? raw / this.minScale : 1;
        k = over === 1 ? raw : (raw > this.maxScale ? this.maxScale : this.minScale) * over ** 0.3;
      }
      const anchor = this.toPlan(g.startX, g.startY, g.view);
      this.render(
        this.resist({
          k,
          cx: anchor.x - (mid.x - this.width / 2) / k,
          cy: anchor.y - (mid.y - this.height / 2) / k,
        }),
      );
    };

    const release = () => {
      const g = this.gesture;
      if (!g || !g.moved) return;
      this.suppressClick = true;
      const first = g.history[0];
      const last = g.history.at(-1);
      const dt = first && last ? last.t - first.t : 0;
      const vx = first && last && dt > 0 ? (last.x - first.x) / dt : 0;
      const vy = first && last && dt > 0 ? (last.y - first.y) / dt : 0;
      const speed = Math.hypot(vx, vy);
      if (g.kind === "pan" && speed > 0.25 && !this.options.reduced()) {
        // Coast to where the flick projects, starting at the finger's speed.
        const dx = project(vx);
        const dy = project(vy);
        const distance = Math.hypot(dx, dy);
        const duration = clamp((EASE_START_SPEED * distance) / speed, 240, 900);
        const v = this.current;
        this.animateTo({ k: v.k, cx: v.cx - dx / v.k, cy: v.cy - dy / v.k }, duration);
      } else {
        this.animateTo(this.current, 280);
      }
    };

    const onUp = (event: PointerEvent) => {
      if (!this.pointers.has(event.pointerId)) return;
      this.pointers.delete(event.pointerId);
      if (this.pointers.size === 0) {
        release();
        this.gesture = null;
      } else {
        // Pinch to pan: carry on with the finger that stayed.
        const moved = this.gesture?.moved ?? false;
        startGesture();
        if (this.gesture) this.gesture.moved = moved;
      }
    };

    const onClick = (event: MouseEvent) => {
      if (!this.suppressClick) return;
      this.suppressClick = false;
      event.stopPropagation();
      event.preventDefault();
    };

    const onWheel = (event: WheelEvent) => {
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? this.height : 1;
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const p = local(event);
        this.zoomBy(Math.exp(-event.deltaY * scale * 0.0025), p.x, p.y, false);
      } else if (this.options.wheel) {
        const dx = event.deltaX * scale;
        const dy = event.deltaY * scale;
        if (this.options.wheel === "pan" && !this.canMove(dx, dy)) return;
        event.preventDefault();
        if (dx === 0 && Math.abs(dy) >= WHEEL_NOTCH) {
          // Notches add up: each one moves the target the running glide is heading for.
          // Shift + wheel goes sideways, as everywhere else.
          if (event.shiftKey) this.panBy(-dy, 0, true);
          else this.panBy(0, -dy, true);
          return;
        }
        this.stop();
        const base = this.current;
        this.render(
          this.resist({
            ...base,
            cx: base.cx + dx / base.k,
            cy: base.cy + dy / base.k,
          }),
        );
      } else {
        return;
      }
      if (this.wheelSettle) clearTimeout(this.wheelSettle);
      this.wheelSettle = setTimeout(() => this.animateTo(this.current, 280), 140);
    };

    element.addEventListener("pointerdown", onDown as EventListener);
    element.addEventListener("pointermove", onMove as EventListener);
    element.addEventListener("pointerup", onUp as EventListener);
    element.addEventListener("pointercancel", onUp as EventListener);
    element.addEventListener("click", onClick as EventListener, true);
    element.addEventListener("wheel", onWheel as EventListener, { passive: false });
    return () => {
      this.stop();
      if (this.wheelSettle) clearTimeout(this.wheelSettle);
      element.removeEventListener("pointerdown", onDown as EventListener);
      element.removeEventListener("pointermove", onMove as EventListener);
      element.removeEventListener("pointerup", onUp as EventListener);
      element.removeEventListener("pointercancel", onUp as EventListener);
      element.removeEventListener("click", onClick as EventListener, true);
      element.removeEventListener("wheel", onWheel as EventListener);
    };
  }

  /** True while a finger or the mouse is moving the plan. */
  get busy(): boolean {
    return this.gesture?.moved ?? false;
  }
}
