import { useEffect, useRef, useState } from "react";
import { cx } from "../lib/cx";
import { useLocale } from "../lib/i18n";
import { useReducedMotion } from "../lib/motion";
import { ParticleField, arrange, samplePoints, type Shape } from "../lib/particles/field";
import { useTheme } from "../lib/theme";

/** From one word to the next, the 2.5 s turn between them included. */
const WORD_MS = 5000;
/** The least a word stays still after the stage comes back into view or plays again. */
const RETURN_MS = 1500;
/** Nearness from which a dot gets each strength while the figure turns, far to near. */
const DEPTH = [
  { from: 0, alpha: 0.3 },
  { from: 0.84, alpha: 0.5 },
  { from: 0.92, alpha: 0.75 },
  { from: 0.99, alpha: 1 },
] as const;
const depthOf = (scale: number) =>
  scale >= DEPTH[3].from ? 3 : scale >= DEPTH[2].from ? 2 : scale >= DEPTH[1].from ? 1 : 0;

export interface ParticleStageProps {
  /** One entry holds still and turns around when pressed; several take turns by themselves. */
  words: readonly string[];
  /** Dots at most; fewer on small panels. */
  dots?: number;
  /** `brand`: signal to teal on the page. `onGradient`: light dots over a gradient card. */
  tone?: "brand" | "onGradient";
  /** The colour band reads right to left instead of left to right: for a panel that sits
   * to the right of the text it leads toward, so the gradient points at the words, not
   * away from them (Ken, 2026-12-19). */
  mirror?: boolean;
  className?: string;
}

/** The word as an alpha mask in CSS pixels, as large as fits, in the page's own typeface. */
function maskOf(word: string, width: number, height: number, family: string) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  const font = (size: number) => `800 ${size}px ${family}`;
  ctx.font = font(100);
  const box = ctx.measureText(word);
  const w = box.actualBoundingBoxLeft + box.actualBoundingBoxRight;
  const h = box.actualBoundingBoxAscent + box.actualBoundingBoxDescent;
  if (!w || !h) return null;
  const scale = Math.min((width * 0.86) / w, (height * 0.74) / h);
  ctx.font = font(100 * scale);
  ctx.fillText(
    word,
    (width - w * scale) / 2 + box.actualBoundingBoxLeft * scale,
    (height - h * scale) / 2 + box.actualBoundingBoxAscent * scale,
  );
  const { data } = ctx.getImageData(0, 0, width, height);
  const alpha = new Uint8Array(width * height);
  for (let i = 0; i < alpha.length; i += 1) alpha[i] = data[i * 4 + 3] ?? 0;
  return alpha;
}

/**
 * Letters made of dots and fine links (DF16). The dots part around the cursor or a finger
 * and close again; a press throws them. Several words change every five seconds through a
 * 360° turn that rests facing slightly aside, not flat (DF17); a single one turns only
 * when pressed. A pause button (WCAG 2.2.2) sits over the figure, shown on hover or focus
 * so it does not sit on the drawing at rest; paused, it stays visible.
 * The loop sleeps between words, once the dots rest, off screen and in a hidden tab.
 * Reduced motion: the first word, drawn once and still.
 *
 * The drawing is decoration; whatever the words say must also stand in the page's text.
 */
export default function ParticleStage({
  words,
  dots = 900,
  tone = "brand",
  mirror = false,
  className,
}: ParticleStageProps) {
  const { t } = useLocale();
  const { resolved } = useTheme();
  const reduced = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(paused);
  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);
  const key = words.join("\n");

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const list = key.split("\n");
    const styles = getComputedStyle(canvas);
    const family = styles.fontFamily;
    const token = (name: string) => styles.getPropertyValue(name).trim();
    const colors =
      tone === "onGradient"
        ? [token("--on-grad"), token("--on-grad"), token("--on-grad-sub")]
        : [token("--nova-color-signal"), token("--particle-mid"), token("--particle-end")];
    const line = colors[0] ?? "currentColor";

    let width = 0;
    let height = 0;
    let field: ParticleField | null = null;
    let index = 0;
    let frame = 0;
    let last = 0;
    let debt = 0;
    let nextAt = 0;
    let timer = 0;
    const shapes = new Map<number, Shape | null>();
    let onScreen = true;
    let disposed = false;

    /** Cutting a word out of the typeface takes a few milliseconds, so it is kept. */
    const shapeAt = (at: number) => {
      const known = shapes.get(at);
      if (known !== undefined || !field) return known ?? null;
      const alpha = maskOf(list[at] ?? "", width, height, family);
      const cut = alpha && samplePoints(alpha, width, height, field.count);
      const shape = cut && arrange(cut.points, cut.step, field.count);
      shapes.set(at, shape);
      return shape;
    };
    const following = () => (index + 1) % list.length;
    const cycling = () => list.length > 1 && !pausedRef.current;

    const draw = () => {
      if (!field) return;
      const { x, y, scale, shape, count, turning } = field;
      if (!shape) return;
      const { links, step } = shape;
      ctx.clearRect(0, 0, width, height);
      // Links fade as they stretch: three strengths, one path each.
      const reach = step * 3.2;
      ctx.strokeStyle = line;
      ctx.lineWidth = 0.75;
      for (let level = 0; level < 3; level += 1) {
        ctx.globalAlpha = [0.42, 0.24, 0.1][level] ?? 0;
        ctx.beginPath();
        for (const [a, b] of links) {
          const ax = x[a] ?? 0;
          const ay = y[a] ?? 0;
          const bx = x[b] ?? 0;
          const by = y[b] ?? 0;
          const d = Math.hypot(ax - bx, ay - by) / reach;
          if (d >= 1 || Math.floor(d * 3) !== level) continue;
          ctx.moveTo(ax, ay);
          ctx.lineTo(bx, by);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // Colour goes left to right across the panel, like the brand gradient (right to left
      // when `mirror`, toward whatever the panel leads into instead of away from it).
      // A long word packs its dots closely; they are drawn fuller there, or the word looks pale.
      const size = Math.min(2.4, Math.max(0.85, Math.min(step * 0.32, 1.35), step * 0.22));
      // Facing the reader all dots are equally near; while turning the far ones fade.
      for (let level = turning ? 0 : 3; level < 4; level += 1) {
        ctx.globalAlpha = DEPTH[level]?.alpha ?? 1;
        colors.forEach((color, band) => {
          ctx.fillStyle = color;
          ctx.beginPath();
          for (let i = 0; i < count; i += 1) {
            const at = Math.min(2, Math.floor(((shape.x[i] ?? 0) / width) * 3));
            if ((mirror ? 2 - at : at) !== band) continue;
            const near = scale[i] ?? 1;
            if (turning && depthOf(near) !== level) continue;
            const r = size * near * (0.7 + ((i * 13) % 7) * 0.1);
            const cx0 = x[i] ?? 0;
            const cy0 = y[i] ?? 0;
            ctx.moveTo(cx0 + r, cy0);
            ctx.arc(cx0, cy0, r, 0, Math.PI * 2);
          }
          ctx.fill();
        });
      }
      ctx.globalAlpha = 1;
    };

    const loop = (now: number) => {
      frame = 0;
      if (!field || disposed) return;
      // Physics runs at 60 Hz whatever the screen's rate; a long gap is not replayed.
      debt = Math.min(debt + (now - last) / (1000 / 60), 3);
      last = now;
      let moving = true;
      while (debt >= 1) {
        moving = field.tick();
        debt -= 1;
      }
      draw();
      if (cycling() && now >= nextAt && !field.turning) {
        const next = shapeAt(following());
        index = following();
        field.turn(next);
        nextAt = now + WORD_MS;
        moving = true;
      }
      if (moving || field.pointer) wake();
      else if (cycling()) {
        // Nothing moves until the next word: cut it now and sleep.
        shapeAt(following());
        clearTimeout(timer);
        timer = window.setTimeout(wake, Math.max(0, nextAt - performance.now()));
      }
    };
    const wake = () => {
      if (frame || reduced || !onScreen || document.hidden || disposed) return;
      if (performance.now() - last > 100) {
        last = performance.now();
        debt = 1;
      }
      frame = requestAnimationFrame(loop);
    };

    /** Back on screen, in the tab or playing again: the word may be read before it changes. */
    const resume = () => {
      nextAt = Math.max(nextAt, performance.now() + RETURN_MS);
      wake();
    };

    const measure = () => {
      const w = Math.round(canvas.clientWidth);
      const h = Math.round(canvas.clientHeight);
      if (!w || !h || (w === width && h === height)) return;
      const first = width === 0;
      width = w;
      height = h;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = w * ratio;
      canvas.height = h * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      field = new ParticleField(Math.min(dots, Math.round((w * h) / 40)), w, h);
      shapes.clear();
      if (first) {
        field.scatter();
        nextAt = performance.now() + WORD_MS;
      }
      const shape = shapeAt(index);
      if (shape) field.take(shape, reduced || !first);
      draw();
      wake();
    };

    const at = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      return { x: event.clientX - box.left, y: event.clientY - box.top };
    };
    const radius = () => Math.min(130, Math.min(width, height) * 0.3);
    const onMove = (event: PointerEvent) => {
      if (!field || reduced) return;
      field.pointer = { ...at(event), radius: radius() };
      wake();
    };
    const onDown = (event: PointerEvent) => {
      if (!field || reduced) return;
      field.burst(at(event), radius() * 1.8);
      if (list.length === 1) field.turn();
      wake();
    };
    const onLeave = () => {
      if (field) field.pointer = null;
      wake();
    };

    // A lifted finger is gone; the mouse is still there after a click.
    const onUp = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") onLeave();
    };

    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    const seen =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(([entry]) => {
            onScreen = entry?.isIntersecting ?? true;
            resume();
          });
    // The letter is cut from the page's typeface: wait for it, or the fallback gets drawn.
    void (document.fonts?.load(`800 100px ${family}`, key) ?? Promise.resolve())
      .catch(() => undefined)
      .then(() => {
        if (disposed) return;
        measure();
        resize?.observe(canvas);
        seen?.observe(canvas);
      });

    canvas.addEventListener("pointermove", onMove, { passive: true });
    canvas.addEventListener("pointerdown", onDown, { passive: true });
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("pointercancel", onLeave);
    canvas.addEventListener("pointerup", onUp);
    document.addEventListener("visibilitychange", resume);
    canvas.addEventListener("nova:wake", resume);
    return () => {
      disposed = true;
      if (frame) cancelAnimationFrame(frame);
      clearTimeout(timer);
      resize?.disconnect();
      seen?.disconnect();
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("pointercancel", onLeave);
      canvas.removeEventListener("pointerup", onUp);
      document.removeEventListener("visibilitychange", resume);
      canvas.removeEventListener("nova:wake", resume);
    };
  }, [key, dots, tone, mirror, reduced, resolved]);

  // Playing again has to restart a loop that went to sleep.
  useEffect(() => {
    if (!paused) canvasRef.current?.dispatchEvent(new Event("nova:wake"));
  }, [paused]);

  return (
    <div className={cx("nova-particles group relative", className)}>
      <canvas ref={canvasRef} aria-hidden="true" className="block size-full touch-pan-y" />
      {words.length > 1 && !reduced ? (
        <button
          type="button"
          onClick={() => setPaused((value) => !value)}
          aria-label={t(paused ? "particles.play" : "particles.pause")}
          className={cx(
            "absolute right-0 bottom-0 grid size-control place-items-center rounded-full text-sub",
            "transition-[background-color,color,opacity] duration-state hover:bg-muted hover:text-ink",
            "focus-visible:outline-2 focus-visible:outline-signal touch:size-tap",
            // Off the drawing until asked for: a hover, a keyboard focus, or already paused
            // (so the resting figure is not covered by a button nobody has reached for yet).
            // Touch has no hover to reveal it, so it stays shown there, as before.
            "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 touch:opacity-100",
            paused && "opacity-100",
          )}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path d={paused ? "M5 3v10l8-5z" : "M4 3h3v10H4zM9 3h3v10H9z"} />
          </svg>
        </button>
      ) : null}
    </div>
  );
}
