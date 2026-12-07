import { useEffect, useRef, type CSSProperties, type ElementType, type ReactNode } from "react";
import { cx } from "../lib/cx";
import { staggerDelay } from "../lib/motion";

/*
 * One IntersectionObserver for every <Reveal> on the page. An element is
 * revealed once: the observer marks it with `data-revealed` and lets it go.
 * React never renders that attribute, so a re-render cannot hide it again.
 * The hidden state, the transition and the reduced-motion fallback live in
 * styles.css (`.nova-reveal`).
 */
let observer: IntersectionObserver | null = null;

function sharedObserver(): IntersectionObserver | null {
  if (typeof IntersectionObserver === "undefined") return null;
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.setAttribute("data-revealed", "");
        observer?.unobserve(entry.target);
      }
    },
    // Start a little before the bottom edge so the motion is seen, not missed.
    { rootMargin: "0px 0px -8% 0px" },
  );
  return observer;
}

export interface RevealProps {
  children: ReactNode;
  /** Position in a cascade: adds a 40 ms step per item, capped after six. */
  index?: number;
  as?: ElementType;
  className?: string;
}

/** Fades content up by 12 px when it first scrolls into view (240 ms, once). */
export function Reveal({ children, index = 0, as: Tag = "div", className }: RevealProps) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const io = sharedObserver();
    if (!io) {
      element.setAttribute("data-revealed", "");
      return;
    }
    io.observe(element);
    return () => io.unobserve(element);
  }, []);

  const delay = staggerDelay(index);
  const style: CSSProperties | undefined = delay ? { transitionDelay: `${delay}ms` } : undefined;

  return (
    <Tag ref={ref} className={cx("nova-reveal", className)} style={style}>
      {children}
    </Tag>
  );
}
