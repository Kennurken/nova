import type { ReactNode } from "react";
import { cx } from "../../lib/cx";
import { Reveal } from "../../ui/Reveal";

/** Page width of the public site: 1200 px of content plus the side padding. */
export const SITE_WIDTH = "mx-auto w-full max-w-[75rem] px-20";

export interface SectionProps {
  id: string;
  title: string;
  lede?: string;
  /**
   * Sections alternate `paper` and `surface` instead of rules between them (A12),
   * so the rhythm reads in both themes without a single divider line.
   */
  tone: "paper" | "surface";
  children: ReactNode;
}

/** One landing section: headline, optional lead, content. 56/64 px apart on phones, 96/112 on desktop. */
export function Section({ id, title, lede, tone, children }: SectionProps) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={cx("scroll-mt-[64px]", tone === "paper" ? "bg-paper" : "bg-surface")}
    >
      <div
        className={cx(
          SITE_WIDTH,
          "grid gap-32 pt-[56px] pb-[64px] stack:pt-[96px] stack:pb-[112px]",
        )}
      >
        <Reveal className="grid max-w-[44rem] gap-12">
          <h2 id={`${id}-title`} className="text-headline">
            {title}
          </h2>
          {lede ? <p className="text-lead text-sub">{lede}</p> : null}
        </Reveal>
        {/* The heading and the section's one block rise in; nothing inside cascades (FE1.4). */}
        <Reveal index={1} className="min-w-0">
          {children}
        </Reveal>
      </div>
    </section>
  );
}
