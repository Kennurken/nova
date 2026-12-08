import { useLayoutEffect, useRef, type ReactNode } from "react";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { animate } from "../../lib/motion";
import { EmptyState, ErrorState, Skeleton } from "../../ui/States";
import { useHomeEntrance } from "./entrance";

/** Blocks start their entrance this far apart; the sixth and later share one delay. */
const BLOCK_STAGGER_MS = 50;
const BLOCK_MAX_INDEX = 5;
const BLOCK_ENTRANCE_MS = 320;

export interface HomeBlockProps {
  /** Position on the page, for the entrance cascade (50 ms per step, capped at 5). */
  index: number;
  /** The block's `h2`. */
  title: string;
  /** A link or quiet button at the right of the title. */
  action?: ReactNode;
  /**
   * `plain`: a surface panel. `tile`: a faint gradient with a 3 px accent bar on top, for a
   * key number. `hero`: the big gradient with text on it, for "what is next".
   */
  tone?: "plain" | "tile" | "hero";
  state: "loading" | "ready" | "empty" | "error";
  /** Shown while `state` is `loading`, in the shape of the final content. */
  skeleton?: ReactNode;
  /** Shown while `state` is `empty`: what is missing and the one action that fills it. */
  empty?: { title: string; text?: string; action?: ReactNode };
  /** Shows a retry button in the `error` state. */
  onRetry?: () => void;
  /** True when the whole block is a target (a link or button area): lifts 2 px and glows on hover. */
  interactive?: boolean;
  /** Grid placement, for example `lg:col-span-7`. */
  className?: string;
  /** Content of the `ready` state. */
  children?: ReactNode;
}

/**
 * The page layout of every role home: one column at 360 px, twelve from `lg` (1024 px).
 * Blocks place themselves with `className="lg:col-span-7"` and the like.
 */
export function HomeGrid({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cx("grid grid-cols-1 items-start gap-16 lg:grid-cols-12", className)}>
      {children}
    </div>
  );
}

const toneClass = {
  plain: "border border-line bg-surface",
  tile: "border border-line bg-grad-tile",
  hero: "bg-grad-hero text-on-grad",
} as const;

/** Error and empty texts are written for a surface: on the hero gradient they sit on a plain inset. */
function OnSurface({ hero, children }: { hero: boolean; children: ReactNode }) {
  return hero ? (
    <div className="mx-16 rounded-md bg-surface text-ink">{children}</div>
  ) : (
    <>{children}</>
  );
}

function DefaultSkeleton() {
  return (
    <div className="grid gap-10">
      <Skeleton className="h-16 w-2/3" />
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-16 w-1/2" />
    </div>
  );
}

/**
 * The card every role home is made of. Owns the four states (loading, ready, empty, error)
 * and the entrance, so a role page only says what the content is.
 */
export function HomeBlock({
  index,
  title,
  action,
  tone = "plain",
  state,
  skeleton,
  empty,
  onRetry,
  interactive = false,
  className,
  children,
}: HomeBlockProps) {
  const { t } = useLocale();
  const entrance = useHomeEntrance();
  const ref = useRef<HTMLElement>(null);

  // The block fades in and rises 12 px, once, after the sign-in. The final state is its CSS.
  useLayoutEffect(() => {
    const node = ref.current;
    if (!entrance || !node) return;
    const run = animate(
      node,
      [
        { opacity: 0, translate: "0 12px" },
        { opacity: 1, translate: "0 0" },
      ],
      { duration: BLOCK_ENTRANCE_MS, delay: Math.min(index, BLOCK_MAX_INDEX) * BLOCK_STAGGER_MS },
    );
    return () => run?.cancel();
  }, [entrance, index]);

  const loading = state === "loading";
  return (
    <section
      ref={ref}
      aria-busy={loading || undefined}
      className={cx(
        "relative min-w-0 overflow-hidden rounded-lg",
        toneClass[tone],
        interactive &&
          "transition-[translate,box-shadow] duration-state ease-out hover:-translate-y-[2px] hover:shadow-glow",
        className,
      )}
    >
      {tone === "tile" ? (
        <span aria-hidden="true" className="absolute inset-x-0 top-0 h-[3px] bg-grad-accent" />
      ) : null}
      <div className="flex flex-wrap items-baseline justify-between gap-x-16 gap-y-4 px-16 pt-16">
        <h2 className="text-section-title font-bold">{title}</h2>
        {action}
      </div>
      <div className="pb-16 pt-12">
        {loading ? (
          <div className="px-16">
            <span className="sr-only" role="status">
              {t("home.blockLoading", { title })}
            </span>
            {skeleton ?? <DefaultSkeleton />}
          </div>
        ) : state === "error" ? (
          <OnSurface hero={tone === "hero"}>
            <ErrorState
              title={t("home.blockErrorTitle")}
              text={t("home.blockErrorText")}
              {...(onRetry ? { onRetry } : {})}
              className="px-16 py-8"
            />
          </OnSurface>
        ) : state === "empty" ? (
          <OnSurface hero={tone === "hero"}>
            <EmptyState
              title={empty?.title ?? t("state.empty")}
              {...(empty?.text ? { text: empty.text } : {})}
              {...(empty?.action ? { action: empty.action } : {})}
              className="px-16 py-8"
            />
          </OnSurface>
        ) : (
          <div className="px-16">{children}</div>
        )}
      </div>
    </section>
  );
}
