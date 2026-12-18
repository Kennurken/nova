import type { MessageKey } from "@nova/i18n";
import type { ReactNode } from "react";
import { cx } from "../lib/cx";
import { useT } from "../lib/i18n";
import { PageHeader } from "./PageHeader";
import { Skeleton } from "./States";

/**
 * Whole-screen loading states (FE9) in the shape of what is coming, so nothing jumps
 * when the data lands: the journal table, a week of the timetable, a floor plan, the
 * map editor. Screen readers hear one "Loading…"; the grey blocks are hidden from them.
 * The pulse stops under reduced motion (`animate-pulse` is turned off globally there).
 */
function Loading({ className, children }: { className?: string; children: ReactNode }) {
  const t = useT();
  return (
    <div aria-busy="true" className={className}>
      <span role="status" className="sr-only">
        {t("state.loading")}
      </span>
      <div aria-hidden="true" className="contents">
        {children}
      </div>
    </div>
  );
}

/** A label above a control: the pickers above the journal and the timetable. */
function FieldSkeleton({ className }: { className?: string }) {
  return (
    <div className={cx("grid gap-6", className)}>
      <Skeleton className="h-12 w-1/3" />
      <Skeleton className="h-control rounded-md touch:h-tap" />
    </div>
  );
}

const CELL_WIDTHS = ["w-[24px]", "w-[20px]", "w-[24px]", "w-[16px]"];

/** The journal: pickers, then names down the left and points across. */
export function TableSkeleton({ rows = 8, columns = 9 }: { rows?: number; columns?: number }) {
  return (
    <Loading className="grid gap-20">
      <div className="grid max-w-content gap-16 stack:grid-cols-3">
        <FieldSkeleton />
        <FieldSkeleton />
        <FieldSkeleton className="hidden stack:grid" />
      </div>
      <GridBlocks rows={rows} columns={columns} />
    </Loading>
  );
}

/** Only the table, for a journal whose pickers are already on screen. */
export function JournalGridSkeleton({
  rows = 8,
  columns = 9,
}: {
  rows?: number;
  columns?: number;
}) {
  return (
    <Loading className="mb-20">
      <GridBlocks rows={rows} columns={columns} />
    </Loading>
  );
}

function GridBlocks({ rows, columns }: { rows: number; columns: number }) {
  return (
    <div className="min-w-0 overflow-hidden rounded-lg border border-line bg-surface">
      <div className="flex items-end gap-16 border-b border-line px-12 py-10">
        <Skeleton className="h-16 w-[120px] shrink-0" />
        {Array.from({ length: columns }, (_, i) => (
          <span key={i} className="grid w-[40px] shrink-0 justify-items-end gap-4">
            <Skeleton className="h-16 w-[36px]" />
            <Skeleton className="h-12 w-[20px]" />
          </span>
        ))}
      </div>
      {Array.from({ length: rows }, (_, row) => (
        <div
          key={row}
          className="flex items-center gap-16 border-b border-line px-12 py-12 last:border-b-0"
        >
          <Skeleton className={cx("h-16 shrink-0", row % 3 === 1 ? "w-[96px]" : "w-[120px]")} />
          {Array.from({ length: columns }, (_, col) => (
            <span key={col} className="flex w-[40px] shrink-0 justify-end">
              <Skeleton className={cx("h-16", CELL_WIDTHS[(row + col) % CELL_WIDTHS.length])} />
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Lessons in a day card: time on the left, subject and room on the right. */
const DAY_LESSONS = [2, 3, 1, 2, 2, 1, 0];

/** A week of the timetable: the group and week controls, then a card per day. */
export function WeekSkeleton() {
  return (
    <Loading className="grid gap-16">
      <div className="flex flex-wrap items-end justify-between gap-12">
        <FieldSkeleton className="w-full max-w-[16rem]" />
        <div className="flex items-center gap-8">
          <Skeleton className="size-control rounded-md touch:size-tap" />
          <span className="grid min-w-[11rem] justify-items-center gap-4">
            <Skeleton className="h-16 w-[9rem]" />
            <Skeleton className="h-12 w-[7rem]" />
          </span>
          <Skeleton className="size-control rounded-md touch:size-tap" />
        </div>
      </div>
      <div className="-mx-content-x-compact flex gap-12 overflow-hidden px-content-x-compact stack:mx-0 stack:grid stack:grid-cols-[repeat(auto-fit,minmax(10rem,1fr))] stack:px-0">
        {DAY_LESSONS.slice(0, 5).map((lessons, day) => (
          <div
            key={day}
            className="grid w-[min(85%,22rem)] shrink-0 content-start gap-8 rounded-lg bg-surface p-12 inset-ring inset-ring-line stack:w-auto"
          >
            <Skeleton className="h-16 w-2/3" />
            <Skeleton className="h-12 w-1/3" />
            {Array.from({ length: lessons }, (_, i) => (
              <div key={i} className="mt-4 grid gap-6 rounded-md bg-paper p-10">
                <Skeleton className="h-12 w-1/2" />
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-[30px] w-plate" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </Loading>
  );
}

/** Rooms of a floor as faint blocks: two rows of rooms either side of a corridor. */
function FloorBlocks() {
  return (
    <div className="grid h-full grid-rows-[1fr_auto_1fr] gap-8 p-16">
      <div className="grid grid-cols-4 gap-8">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-full rounded-sm" />
        ))}
      </div>
      <Skeleton className="h-24 rounded-sm opacity-60" />
      <div className="grid grid-cols-[2fr_1fr_1fr] gap-8">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-full rounded-sm" />
        ))}
      </div>
    </div>
  );
}

/** The map: search and floors on top, the plan with the room card beside it. */
export function PlanSkeleton() {
  return (
    <Loading className="grid gap-12">
      <div className="grid gap-12 stack:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] stack:items-end">
        <FieldSkeleton />
        <div className="flex flex-wrap items-center gap-8 stack:justify-end">
          <Skeleton className="h-control w-[12rem] rounded-md touch:h-tap" />
          <Skeleton className="h-[48px] w-[10rem] rounded-lg" />
        </div>
      </div>
      <div className="grid gap-16 stack:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="h-[max(22rem,calc(100dvh-17rem))] rounded-lg border border-line bg-surface stack:h-[min(72vh,46rem)]">
          <FloorBlocks />
        </div>
        <div className="hidden content-start gap-12 rounded-lg border border-line bg-surface p-16 stack:grid">
          <Skeleton className="h-[64px] w-plate" />
          <Skeleton className="h-16 w-2/3" />
          <Skeleton className="h-16 w-1/2" />
        </div>
      </div>
    </Loading>
  );
}

/** The map editor: a toolbar, then layers, the canvas and the properties. From 1024 px only, as the editor. */
export function EditorSkeleton() {
  return (
    <Loading className="hidden gap-12 lg:grid">
      <Skeleton className="h-[52px] w-full rounded-lg" />
      <div className="grid h-[min(72vh,46rem)] grid-cols-[14rem_minmax(0,1fr)_16rem] gap-12">
        <div className="grid content-start gap-8 rounded-lg border border-line bg-surface p-12">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className={cx("h-16", i % 2 ? "w-2/3" : "w-full")} />
          ))}
        </div>
        <div className="rounded-lg border border-line bg-surface">
          <FloorBlocks />
        </div>
        <div className="grid content-start gap-8 rounded-lg border border-line bg-surface p-12">
          <Skeleton className="h-16 w-1/2" />
          <Skeleton className="h-control rounded-md" />
          <Skeleton className="h-control rounded-md" />
        </div>
      </div>
    </Loading>
  );
}

/** Students: the group picker and the roster, the card beside it from `stack`. */
export function RosterSkeleton() {
  return (
    <Loading className="grid gap-16 stack:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
      <div className="grid content-start gap-12">
        <FieldSkeleton />
        <div className="grid gap-4 rounded-lg border border-line bg-surface p-4">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="grid gap-6 px-12 py-10">
              <Skeleton className={cx("h-16", i % 2 ? "w-2/3" : "w-3/4")} />
              <Skeleton className="h-12 w-1/3" />
            </div>
          ))}
        </div>
      </div>
      <div className="hidden content-start gap-12 rounded-lg border border-line bg-surface p-20 stack:grid">
        <Skeleton className="h-[28px] w-1/2" />
        <Skeleton className="h-16 w-1/3" />
        <Skeleton className="mt-12 h-[12rem] w-full" />
      </div>
    </Loading>
  );
}

/** A student's profile: the plate with the name, then the text and the contacts. */
export function ProfileSkeleton() {
  return (
    <Loading className="grid max-w-content gap-24">
      <div className="flex items-start gap-16 stack:gap-24">
        <Skeleton className="size-[72px] rounded-lg stack:size-[112px]" />
        <div className="grid flex-1 gap-10">
          <Skeleton className="h-[32px] w-2/3" />
          <Skeleton className="h-16 w-1/3" />
        </div>
      </div>
      <Skeleton className="h-[8rem] w-full rounded-lg" />
    </Loading>
  );
}

/** The rating: three steps of the podium, then the cards. */
export function RatingSkeleton() {
  return (
    <Loading className="grid max-w-content gap-28">
      <div className="-mx-8 grid max-w-[44rem] grid-cols-3 items-end gap-x-6 stack:mx-0 stack:gap-x-12">
        {[
          "h-[180px] stack:h-[220px]",
          "h-[230px] stack:h-[290px]",
          "h-[156px] stack:h-[184px]",
        ].map((height) => (
          <Skeleton key={height} className={cx("rounded-lg", height)} />
        ))}
      </div>
      <div className="grid gap-8 lg:grid-cols-2 lg:gap-x-12">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <Skeleton key={i} className="h-[56px] rounded-md" />
        ))}
      </div>
    </Loading>
  );
}

/** The shop (DF7): the balance strip, then three rows of catalog cards. */
export function ShopSkeleton() {
  return (
    <Loading className="grid max-w-content gap-24">
      <div className="flex flex-wrap gap-32 rounded-lg border border-line bg-surface p-16">
        {[0, 1, 2].map((i) => (
          <div key={i} className="grid gap-8">
            <Skeleton className="h-12 w-[5rem]" />
            <Skeleton className="h-[28px] w-[3rem]" />
          </div>
        ))}
      </div>
      {[0, 1, 2].map((row) => (
        <div key={row} className="grid gap-16">
          <Skeleton className="h-16 w-[8rem]" />
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-[96px] rounded-md" />
            ))}
          </div>
        </div>
      ))}
    </Loading>
  );
}

/** A screen still loading its code: its title at once, the body as a skeleton. */
export function PendingPage({ titleKey, children }: { titleKey: MessageKey; children: ReactNode }) {
  const t = useT();
  return (
    <>
      <PageHeader title={t(titleKey)} />
      {children}
    </>
  );
}
