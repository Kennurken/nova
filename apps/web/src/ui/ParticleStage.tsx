import { useEffect, useRef, useState } from "react";
import { cx } from "../lib/cx";
import { useLocale } from "../lib/i18n";
import { useReducedMotion } from "../lib/motion";
import { ParticleField, samplePoints } from "../lib/particles/field";
import { useTheme } from "../lib/theme";

/** How long a word stays readable before the dots move on, and the time they travel. */
const HOLD_MS = 2600;

export interface ParticleStageProps {
  /** One entry holds still and only answers the pointer; several take turns. */
  words: readonly string[];
  /** Dots at most; fewer on small panels. */
  dots?: number;
  /** `brand`: signal to teal on the page. `onGradient`: light dots over a gradient card. */
  tone?: "brand" | "onGradient";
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
 * and close again; a press throws them. The loop sleeps once they rest, off screen and in
 * a hidden tab, so an untouched letter costs nothing. With several words there is a pause
 * button (WCAG 2.2.2). Reduced motion: the first word, drawn once and still.
 *
 * The drawing is decoration; whatever the words say must also stand in the page's text.
 */
export default function ParticleStage({
  words,
  dots = 900,
  tone = "brand",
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
    let heldSince = 0;
    let onScreen = true;
    let disposed = false;

    const show = (jump: boolean) => {
      if (!field) return;
      const alpha = maskOf(list[index] ?? "", width, height, family);
      if (!alpha) return;
      const { points, step } = samplePoints(alpha, width, height, field.count);
      field.shape(points, step, jump);
      heldSince = performance.now();
    };

    const draw = () => {
      if (!field) return;
      const { x, y, links, step, count } = field;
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
      // Colour goes left to right across the panel, like the brand gradient.
      const size = Math.min(2.4, Math.max(0.85, step * 0.22));
      colors.forEach((color, band) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        for (let i = 0; i < count; i += 1) {
          const px = field?.tx[i] ?? 0;
          if (Math.min(2, Math.floor((px / width) * 3)) !== band) continue;
          const r = size * (0.7 + ((i * 13) % 7) * 0.1);
          const cx0 = x[i] ?? 0;
          const cy0 = y[i] ?? 0;
          ctx.moveTo(cx0 + r, cy0);
          ctx.arc(cx0, cy0, r, 0, Math.PI * 2);
        }
        ctx.fill();
      });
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
      const cycling = list.length > 1 && !pausedRef.current;
      if (cycling && now - heldSince > HOLD_MS) {
        index = (index + 1) % list.length;
        show(false);
      }
      if (moving || cycling || field.pointer) wake();
    };
    const wake = () => {
      if (frame || reduced || !onScreen || document.hidden || disposed) return;
      if (performance.now() - last > 100) {
        last = performance.now();
        debt = 1;
      }
      frame = requestAnimationFrame(loop);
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
      if (!field) {
        field = new ParticleField(Math.min(dots, Math.round((w * h) / 40)));
        field.scatter(w, h);
      }
      show(reduced || !first);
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
            wake();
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
    document.addEventListener("visibilitychange", wake);
    canvas.addEventListener("nova:wake", wake);
    return () => {
      disposed = true;
      if (frame) cancelAnimationFrame(frame);
      resize?.disconnect();
      seen?.disconnect();
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("pointercancel", onLeave);
      canvas.removeEventListener("pointerup", onUp);
      document.removeEventListener("visibilitychange", wake);
      canvas.removeEventListener("nova:wake", wake);
    };
  }, [key, dots, tone, reduced, resolved]);

  // Playing again has to restart a loop that went to sleep.
  useEffect(() => {
    if (!paused) canvasRef.current?.dispatchEvent(new Event("nova:wake"));
  }, [paused]);

  return (
    <div className={cx("nova-particles relative", className)}>
      <canvas ref={canvasRef} aria-hidden="true" className="block size-full touch-pan-y" />
      {words.length > 1 && !reduced ? (
        <button
          type="button"
          onClick={() => setPaused((value) => !value)}
          aria-label={t(paused ? "particles.play" : "particles.pause")}
          className="absolute right-0 bottom-0 grid size-control place-items-center rounded-full text-sub transition-colors duration-state hover:bg-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-signal touch:size-tap"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path d={paused ? "M5 3v10l8-5z" : "M4 3h3v10H4zM9 3h3v10H9z"} />
          </svg>
        </button>
      ) : null}
    </div>
  );
}
