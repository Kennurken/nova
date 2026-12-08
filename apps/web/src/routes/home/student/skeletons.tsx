import { Skeleton } from "../../../ui/States";

/** The hero while it loads: text lines on the left, the plan on the right. */
export function PlanSkeleton() {
  return (
    <div className="grid gap-16 stack:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <div className="grid content-start gap-10">
        <Skeleton className="h-32 w-2/3" />
        <Skeleton className="h-16 w-1/2" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-16 w-3/4" />
      </div>
      <Skeleton className="h-[12rem] w-full" />
    </div>
  );
}

export function RowsSkeleton({ rows }: { rows: number }) {
  return (
    <div className="grid gap-10">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-24 w-full" />
      ))}
    </div>
  );
}

export function TilesSkeleton() {
  return (
    <div className="grid grid-cols-[auto_1fr] items-center gap-16">
      <Skeleton className="size-[7rem] rounded-full" />
      <div className="grid gap-10">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-3/4" />
      </div>
    </div>
  );
}
