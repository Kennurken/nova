import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { motion } from "@nova/ui-tokens";
import { animate, prefersReducedMotion, staggerDelay } from "../../../lib/motion";
import { useHomeEntrance } from "../entrance";

/** Rows rise 6 px and fade in, 40 ms apart, after their block has started to appear. */
const ROWS_AFTER_BLOCK_MS = 160;

/** Entrance of the rows of a list (first home render after sign-in only; six rows at most). */
export function useRowsEntrance(list: RefObject<HTMLElement | null>): void {
  const entrance = useHomeEntrance();
  useLayoutEffect(() => {
    const node = list.current;
    if (!entrance || !node) return;
    const runs = [...node.children].slice(0, motion.staggerMax).map((row, i) =>
      animate(
        row,
        [
          { opacity: 0, translate: "0 6px" },
          { opacity: 1, translate: "0 0" },
        ],
        { duration: "enter", delay: ROWS_AFTER_BLOCK_MS + staggerDelay(i) },
      ),
    );
    return () => runs.forEach((run) => run?.cancel());
  }, [entrance, list]);
}

/** A thin bar that fills from 0 to `share` (0 to 1) on the entrance, and is simply filled otherwise. */
export function FillBar({ share, className }: { share: number; className?: string }) {
  const entrance = useHomeEntrance();
  const fill = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const node = fill.current;
    if (!entrance || !node) return;
    const run = animate(node, [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], {
      duration: motion.count,
    });
    return () => run?.cancel();
  }, [entrance]);
  const clamped = Math.max(0, Math.min(1, share));
  return (
    <span
      aria-hidden="true"
      className={`block h-6 overflow-hidden rounded-full bg-muted ${className ?? ""}`}
    >
      <span
        ref={fill}
        className="block h-full origin-left rounded-full bg-grad-accent"
        style={{ width: `${clamped * 100}%` }}
      />
    </span>
  );
}

/** The "now" signal: a dot that breathes (opacity, 2 s). Still under reduced motion. */
export function SignalDot({ className }: { className?: string }) {
  const dot = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const node = dot.current;
    if (!node || typeof node.animate !== "function" || prefersReducedMotion()) return;
    const run = node.animate([{ opacity: 1 }, { opacity: 0.35 }, { opacity: 1 }], {
      duration: 2000,
      iterations: Infinity,
      easing: "ease-in-out",
    });
    return () => run.cancel();
  }, []);
  return (
    <span
      ref={dot}
      aria-hidden="true"
      className={`inline-block h-8 w-8 shrink-0 rounded-full ${className ?? "bg-on-grad"}`}
    />
  );
}
