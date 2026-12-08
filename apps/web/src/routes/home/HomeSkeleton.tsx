import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { Skeleton } from "../../ui/States";
import { HomeGrid } from "./HomeBlock";

function SkeletonBlock({ className, rows }: { className?: string; rows: number }) {
  return (
    <div className={cx("grid gap-12 rounded-lg border border-line bg-surface p-16", className)}>
      <Skeleton className="h-16 w-1/3" />
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className={cx("h-24", i % 2 ? "w-3/4" : "w-full")} />
      ))}
    </div>
  );
}

/**
 * What shows while a role's page chunk loads: blocks in the shape of the final layout
 * (one wide, one narrow, one full row), so the page does not jump when the real one arrives.
 */
export function HomeSkeleton() {
  const { t } = useLocale();
  return (
    <div aria-busy="true">
      <span className="sr-only" role="status">
        {t("state.loading")}
      </span>
      <HomeGrid>
        <SkeletonBlock rows={3} className="lg:col-span-7" />
        <SkeletonBlock rows={3} className="lg:col-span-5" />
        <SkeletonBlock rows={2} className="lg:col-span-12" />
      </HomeGrid>
    </div>
  );
}
