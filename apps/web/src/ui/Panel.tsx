import type { ReactNode } from "react";
import { cx } from "../lib/cx";

export interface PanelProps {
  /** Section title above the panel, as in the mockup. */
  title?: ReactNode;
  /** A link or quiet button at the right of the title. */
  action?: ReactNode;
  /** Adds the standard 16 px inner padding. Off for tables and lists. */
  padded?: boolean;
  className?: string;
  children: ReactNode;
}

export function Panel({ title, action, padded = false, className, children }: PanelProps) {
  return (
    <section className={cx("min-w-0", className)}>
      {title || action ? (
        <div className="mb-10 flex flex-wrap items-baseline justify-between gap-x-16 gap-y-4">
          {title ? <h2 className="text-section-title font-bold">{title}</h2> : <span />}
          {action}
        </div>
      ) : null}
      <div className={cx("rounded-lg border border-line bg-surface", padded && "p-16")}>
        {children}
      </div>
    </section>
  );
}
