import { useLayoutEffect, type RefObject } from "react";
import { animate, staggerDelay } from "../../../lib/motion";
import { useHomeEntrance } from "../entrance";

/** Rows of a list rise 6 px and fade in, 40 ms apart, six at most; only on the home entrance. */
export function useStaggerRows(list: RefObject<HTMLElement | null>): void {
  const entrance = useHomeEntrance();
  useLayoutEffect(() => {
    const node = list.current;
    if (!entrance || !node) return;
    const runs = [...node.children].slice(0, 6).map((row, i) =>
      animate(
        row,
        [
          { opacity: 0, translate: "0 6px" },
          { opacity: 1, translate: "0 0" },
        ],
        { duration: 240, delay: 120 + staggerDelay(i) },
      ),
    );
    return () => runs.forEach((run) => run?.cancel());
  }, [entrance, list]);
}
