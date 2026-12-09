import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cx } from "../../lib/cx";
import { motion } from "@nova/ui-tokens";
import { animate } from "../../lib/motion";

export type StageDirection = "forward" | "back";

const SHIFT = 12;
const FIELD = "input:not([type=hidden]):not([disabled]), select, textarea";

export interface StepStageProps<S> {
  /** The step to show; a change plays the exit, swaps the content, then plays the enter. */
  step: S;
  /** Same `key` means the same step (the content stays, nothing moves). */
  stepKey: string;
  direction: StageDirection;
  render: (step: S) => ReactNode;
}

/**
 * Holds one step of a multi-step form. A new step leaves toward the side it came from
 * (forward: left, 12 px + opacity), the next one arrives from the other side (240 ms), the
 * height follows through `grid-template-rows` (only while one step replaces another), and
 * focus lands on the first field.
 * Under reduced motion only the opacity fades; without WAAPI (tests) the swap is instant.
 */
export function StepStage<S>({ step, stepKey, direction, render }: StepStageProps<S>) {
  const content = useRef<HTMLDivElement>(null);
  const exiting = useRef<Animation | null>(null);
  const first = useRef(true);
  const [shown, setShown] = useState({ step, stepKey });
  // `sliding`: a step is being replaced. Only then does the height glide; content that
  // loads or appears inside a step (an error, the TOTP code, a window resize) follows at
  // once, so no layout is animated outside the swap.
  // Set while rendering (not in an effect), the moment a new `stepKey` comes in.
  const [slide, setSlide] = useState({ key: stepKey, on: false });
  if (slide.key !== stepKey) setSlide({ key: stepKey, on: true });
  const sliding = slide.on;
  const stopSliding = useCallback(() => setSlide((s) => (s.on ? { ...s, on: false } : s)), []);
  const [height, setHeight] = useState<number | null>(null);
  const sign = direction === "forward" ? 1 : -1;

  useLayoutEffect(() => {
    if (stepKey === shown.stepKey) return;
    const element = content.current;
    const leave = element
      ? animate(
          element,
          [
            { opacity: 1, transform: "translateX(0)" },
            { opacity: 0, transform: `translateX(${-sign * SHIFT}px)` },
          ],
          { duration: "exit", fill: "forwards" },
        )
      : null;
    if (!leave) {
      setShown({ step, stepKey });
      return;
    }
    exiting.current = leave;
    element?.setAttribute("inert", "");
    let cancelled = false;
    void leave.finished.then(
      () => {
        if (!cancelled) setShown({ step, stepKey });
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [step, stepKey, shown, sign]);

  // The new step is in the DOM: enter it and move focus to its first field.
  useLayoutEffect(() => {
    const element = content.current;
    if (!element) return;
    if (first.current) {
      first.current = false;
      return;
    }
    exiting.current?.cancel();
    exiting.current = null;
    element.removeAttribute("inert");
    // The height transition ends the slide (`onTransitionEnd`); when the height does not
    // change no transition runs, so this timer ends it instead.
    const settle = setTimeout(() => stopSliding(), motion.enter + 100);
    animate(
      element,
      [
        { opacity: 0, transform: `translateX(${sign * SHIFT}px)` },
        { opacity: 1, transform: "translateX(0)" },
      ],
      { duration: "enter" },
    );

    const focusFirst = () => {
      const target =
        element.querySelector<HTMLElement>(FIELD) ?? element.querySelector<HTMLElement>("h1");
      if (!target) return false;
      if (target.tagName === "H1") target.tabIndex = -1;
      target.focus({ preventScroll: true });
      return true;
    };
    if (focusFirst()) return () => clearTimeout(settle);
    // A step that loads its field (TOTP enrolment): wait for it, at most two seconds.
    const watcher = new MutationObserver(() => {
      if (element.querySelector(FIELD) && focusFirst()) watcher.disconnect();
    });
    watcher.observe(element, { childList: true, subtree: true });
    const stop = setTimeout(() => watcher.disconnect(), 2000);
    return () => {
      watcher.disconnect();
      clearTimeout(stop);
      clearTimeout(settle);
    };
    // Only a change of the shown step re-runs this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown.stepKey]);

  const measure = useCallback((node: HTMLDivElement | null) => {
    content.current = node;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setHeight(entry.contentRect.height);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      className={cx(
        "grid",
        sliding &&
          "transition-[grid-template-rows] duration-enter ease-out motion-reduce:transition-none",
      )}
      style={height === null ? undefined : { gridTemplateRows: `${height}px` }}
      onTransitionEnd={(event) => {
        if (event.target === event.currentTarget && event.propertyName === "grid-template-rows") {
          stopSliding();
        }
      }}
    >
      {/* Padding and the opposite margin keep focus rings from being clipped by overflow. */}
      <div className="-m-4 min-h-0 overflow-hidden p-4">
        <div ref={measure}>{render(stepKey === shown.stepKey ? step : shown.step)}</div>
      </div>
    </div>
  );
}
