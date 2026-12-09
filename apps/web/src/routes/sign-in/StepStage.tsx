import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cx } from "../../lib/cx";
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
 * height follows through `grid-template-rows` (only once a step has changed), and focus
 * lands on the first field.
 * Under reduced motion only the opacity fades; without WAAPI (tests) the swap is instant.
 */
export function StepStage<S>({ step, stepKey, direction, render }: StepStageProps<S>) {
  const content = useRef<HTMLDivElement>(null);
  const exiting = useRef<Animation | null>(null);
  const first = useRef(true);
  // `moved`: a step has changed at least once. Before that the height follows its content
  // without a transition, so a block loading into the first step does not slide the page.
  const [shown, setShown] = useState({ step, stepKey, moved: false });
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
      setShown({ step, stepKey, moved: true });
      return;
    }
    exiting.current = leave;
    element?.setAttribute("inert", "");
    let cancelled = false;
    void leave.finished.then(
      () => {
        if (!cancelled) setShown({ step, stepKey, moved: true });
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
    if (focusFirst()) return;
    // A step that loads its field (TOTP enrolment): wait for it, at most two seconds.
    const watcher = new MutationObserver(() => {
      if (element.querySelector(FIELD) && focusFirst()) watcher.disconnect();
    });
    watcher.observe(element, { childList: true, subtree: true });
    const stop = setTimeout(() => watcher.disconnect(), 2000);
    return () => {
      watcher.disconnect();
      clearTimeout(stop);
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
        shown.moved &&
          "transition-[grid-template-rows] duration-enter ease-out motion-reduce:transition-none",
      )}
      style={height === null ? undefined : { gridTemplateRows: `${height}px` }}
    >
      {/* Padding and the opposite margin keep focus rings from being clipped by overflow. */}
      <div className="-m-4 min-h-0 overflow-hidden p-4">
        <div ref={measure}>{render(stepKey === shown.stepKey ? step : shown.step)}</div>
      </div>
    </div>
  );
}
