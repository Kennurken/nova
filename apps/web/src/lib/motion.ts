/**
 * Motion primitives (docs/plans/FRONTEND.md, FE0). No library: WAAPI for
 * programmatic motion, View Transitions for state swaps, CSS for the rest.
 *
 * The final state always lives in CSS or markup; these helpers only animate
 * toward it. Under `prefers-reduced-motion: reduce` movement is dropped and
 * at most a short opacity fade remains, so nothing depends on motion.
 */
import { motion, type MotionDuration } from "@nova/ui-tokens";
import { useSyncExternalStore } from "react";

const REDUCED_QUERY = "(prefers-reduced-motion: reduce)";

const reducedQuery = () =>
  typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia(REDUCED_QUERY)
    : null;

/** True when the person asked the system for less motion. */
export function prefersReducedMotion(): boolean {
  return reducedQuery()?.matches ?? false;
}

function subscribeReduced(onChange: () => void) {
  const query = reducedQuery();
  query?.addEventListener("change", onChange);
  return () => query?.removeEventListener("change", onChange);
}

/** Live `prefers-reduced-motion`, re-renders when the setting changes. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReduced, prefersReducedMotion, () => false);
}

export const easing = { out: motion.easeOut, inOut: motion.easeInOut } as const;

/** Delay of item `index` in a cascade: 40 ms steps, capped after six items. */
export function staggerDelay(index: number): number {
  return Math.min(Math.max(index, 0), motion.staggerMax - 1) * motion.stagger;
}

export interface AnimateOptions {
  /** A token name or milliseconds. */
  duration?: MotionDuration | number;
  easing?: keyof typeof easing;
  delay?: number;
  /** `"forwards"` keeps the last frame, for an exit that ends in removal. */
  fill?: FillMode;
}

const opacityOnly = (keyframes: Keyframe[]): Keyframe[] | null =>
  keyframes.every((frame) => frame.opacity !== undefined)
    ? keyframes.map(({ opacity, offset }) =>
        offset === undefined ? { opacity } : { opacity, offset },
      )
    : null;

/**
 * `element.animate()` with Nova's durations and curves. Returns `null` when
 * nothing runs: no WAAPI (old browser, tests) or reduced motion without an
 * opacity change to keep. Under reduced motion only opacity animates, for
 * `reducedFade` ms, with no delay.
 *
 * Keyframes run toward the element's CSS state and are not kept afterwards
 * (the default `fill: "backwards"` only covers the delay), so the end state
 * must already be the element's own style.
 */
export function animate(
  element: Element,
  keyframes: Keyframe[],
  options: AnimateOptions = {},
): Animation | null {
  if (typeof element.animate !== "function") return null;
  const { duration = "enter", easing: curve = "out", delay = 0, fill = "backwards" } = options;

  if (prefersReducedMotion()) {
    const fade = opacityOnly(keyframes);
    if (!fade) return null;
    return element.animate(fade, {
      duration: motion.reducedFade,
      easing: "linear",
      fill: fill === "forwards" ? "forwards" : "none",
    });
  }

  return element.animate(keyframes, {
    duration: typeof duration === "number" ? duration : motion[duration],
    easing: easing[curve],
    delay,
    fill,
  });
}

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void | Promise<void>) => {
    updateCallbackDone: Promise<void>;
  };
};

/**
 * Runs `update` inside a View Transition when the browser has one and the
 * person has not asked for less motion; otherwise runs it straight away.
 * React state updates inside must be wrapped in `flushSync`, so the new DOM
 * exists when the browser takes its "after" snapshot.
 * Resolves once the DOM is updated, never waits for the animation.
 */
export async function withViewTransition(update: () => void | Promise<void>): Promise<void> {
  const doc = document as ViewTransitionDocument;
  if (typeof doc.startViewTransition !== "function" || prefersReducedMotion()) {
    await update();
    return;
  }
  await doc.startViewTransition(update).updateCallbackDone;
}
