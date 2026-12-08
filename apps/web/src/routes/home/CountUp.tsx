import { useLayoutEffect, useRef } from "react";
import { motion } from "@nova/ui-tokens";
import { cx } from "../../lib/cx";
import { prefersReducedMotion } from "../../lib/motion";
import { useLocale } from "../../lib/i18n";
import { useHomeEntrance } from "./entrance";

export interface CountUpProps {
  value: number;
  /** Turns a number into text. Default: rounded, in the interface language. */
  format?: (n: number) => string;
  className?: string;
}

/** Ease-out for a number: fast start, soft landing (a per-frame cousin of the `ease-out` token). */
const easeOutExpo = (x: number) => 1 - Math.pow(1 - x, 4);

/**
 * A number that counts up from 0 to `value` in `dur-count` (900 ms) on the first home
 * render after sign-in. Everywhere else, and under reduced motion, it is the final value
 * at once. Screen readers always get the final value: the moving digits are `aria-hidden`
 * and a visually hidden copy holds the real number from the first render.
 */
export function CountUp({ value, format, className }: CountUpProps) {
  const { locale } = useLocale();
  const entrance = useHomeEntrance();
  const text = (n: number) => (format ? format(n) : Math.round(n).toLocaleString(locale));
  const visible = useRef<HTMLSpanElement>(null);
  const played = useRef(false);

  // The visible digits are written here, never by React, so frames never re-render.
  // The format function is read at call time: a new closure each render must not restart it.
  const textRef = useRef(text);
  useLayoutEffect(() => {
    textRef.current = text;
  });

  useLayoutEffect(() => {
    const node = visible.current;
    if (!node) return;
    const animate = entrance && !played.current && !prefersReducedMotion() && value !== 0;
    played.current = true;
    if (!animate) {
      node.textContent = textRef.current(value);
      return;
    }
    node.textContent = textRef.current(0);
    let frame = 0;
    const start = performance.now();
    const tick = (nowMs: number) => {
      const progress = Math.min((nowMs - start) / motion.count, 1);
      node.textContent = textRef.current(value * easeOutExpo(progress));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      node.textContent = textRef.current(value);
    };
  }, [value, entrance]);

  return (
    <>
      <span aria-hidden="true" ref={visible} className={cx("tabular-nums", className)} />
      <span className="sr-only">{text(value)}</span>
    </>
  );
}
