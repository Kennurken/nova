import { useLayoutEffect, useRef, type ElementType, type ReactNode } from "react";
import { animate, staggerDelay } from "../../../lib/motion";
import { useHomeEntrance } from "../entrance";

/** Rows rise 6 px and fade in 40 ms apart, the first six only, on the home entrance only. */
const FIRST_ROW_DELAY_MS = 160;

/**
 * A list whose rows play a short cascade when it mounts during the first home render after
 * a sign-in. Any other time (and with reduced motion, down to a fade) the rows are final at once.
 */
export function StaggerList({
  as: Tag = "ul",
  className,
  children,
}: {
  as?: ElementType;
  className?: string;
  children: ReactNode;
}) {
  const entrance = useHomeEntrance();
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!entrance || !node) return;
    const runs = [...node.children].slice(0, 6).map((row, i) =>
      animate(
        row,
        [
          { opacity: 0, translate: "0 6px" },
          { opacity: 1, translate: "0 0" },
        ],
        { duration: "enter", delay: FIRST_ROW_DELAY_MS + staggerDelay(i) },
      ),
    );
    return () => runs.forEach((run) => run?.cancel());
  }, [entrance]);
  return (
    <Tag ref={ref} className={className}>
      {children}
    </Tag>
  );
}
