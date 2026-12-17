import { useState, type KeyboardEvent, type PointerEvent } from "react";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import type { WeekPoint } from "./gradeStats";

/** Round limits around the line, so a steady student does not get a jagged mountain. */
export function scaleOf(points: readonly WeekPoint[]): { low: number; high: number } {
  const values = points.map((point) => point.average);
  const low = Math.max(0, Math.floor((Math.min(...values) - 5) / 10) * 10);
  const high = Math.min(100, Math.ceil((Math.max(...values) + 5) / 10) * 10);
  return { low, high };
}

function place(points: readonly WeekPoint[]) {
  const { low, high } = scaleOf(points);
  const first = points[0]?.week ?? 0;
  const span = Math.max((points.at(-1)?.week ?? 0) - first, 1);
  return points.map((point) => ({
    x: ((point.week - first) / span) * 100,
    y: 100 - ((point.average - low) / (high - low)) * 100,
  }));
}

/** The line alone, stretched to its box; the stroke keeps its width. */
function Line({ points }: { points: readonly WeekPoint[] }) {
  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden="true"
      className="absolute inset-0 size-full overflow-visible"
    >
      <polyline
        points={place(points)
          .map(({ x, y }) => `${x.toFixed(2)},${y.toFixed(2)}`)
          .join(" ")}
        fill="none"
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
        className="stroke-signal"
      />
    </svg>
  );
}

/** A small line beside a subject; the numbers stand next to it as text. */
export function Sparkline({
  points,
  className,
}: {
  points: readonly WeekPoint[];
  className?: string;
}) {
  if (points.length < 2) return <span className={className} />;
  return (
    <span className={cx("relative block", className)}>
      <Line points={points} />
    </span>
  );
}

/**
 * Weekly average over the term (DF4): one line, a crosshair that snaps to the nearest week
 * under the pointer or the arrow keys, and the value in words above it. The same numbers
 * are in a table for screen readers.
 */
export function TrendChart({ points }: { points: readonly WeekPoint[] }) {
  const { t, locale } = useLocale();
  const [picked, setPicked] = useState<number | null>(null);
  const last = points.length - 1;
  const at = Math.min(picked ?? last, last);
  const point = points[at];
  const spots = place(points);
  const spot = spots[at];
  if (!point || !spot || points.length < 2) return null;
  const { low, high } = scaleOf(points);
  const ticks = [high, (high + low) / 2, low];
  const number = (value: number) =>
    value.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  function onMove(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * 100;
    const nearest = spots.reduce(
      (best, candidate, i) =>
        Math.abs(candidate.x - x) < Math.abs((spots[best]?.x ?? 0) - x) ? i : best,
      0,
    );
    setPicked(nearest);
  }
  function onKey(event: KeyboardEvent) {
    const next =
      event.key === "ArrowLeft"
        ? Math.max(0, at - 1)
        : event.key === "ArrowRight"
          ? Math.min(last, at + 1)
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    setPicked(next);
  }

  return (
    <figure className="grid min-w-0 gap-12">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-16 gap-y-2">
        <span className="text-small text-sub">{t("grades.mine.trendTitle")}</span>
        <span role="status" className="text-small text-sub tabular-nums">
          <strong className="text-body font-bold text-ink">{number(point.average)}</strong>{" "}
          {t("grades.mine.weekReadout", { week: point.week, count: point.count })}
        </span>
      </figcaption>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-10 gap-y-6 pr-6">
        <div
          aria-hidden="true"
          className="relative grid w-[1.75rem] text-right text-micro text-sub tabular-nums"
        >
          {ticks.map((tick, i) => (
            <span
              key={tick}
              className="absolute right-0 -translate-y-1/2"
              style={{ top: `${i * 50}%` }}
            >
              {tick}
            </span>
          ))}
        </div>
        <div
          tabIndex={0}
          role="group"
          aria-label={t("grades.mine.trendLabel")}
          onPointerMove={onMove}
          onPointerDown={onMove}
          onPointerLeave={() => setPicked(null)}
          onKeyDown={onKey}
          onBlur={() => setPicked(null)}
          className="relative h-[8.5rem] touch-pan-y rounded-sm focus-visible:outline-2 focus-visible:outline-offset-6 focus-visible:outline-signal"
        >
          {ticks.map((tick, i) => (
            <span
              key={tick}
              aria-hidden="true"
              className="absolute inset-x-0 border-t border-line"
              style={{ top: `${i * 50}%` }}
            />
          ))}
          {picked === null ? null : (
            <span
              aria-hidden="true"
              className="absolute inset-y-0 border-l border-line-strong"
              style={{ left: `${spot.x}%` }}
            />
          )}
          <Line points={points} />
          <span
            aria-hidden="true"
            className="absolute size-10 -translate-1/2 rounded-full bg-signal ring-2 ring-surface"
            style={{ left: `${spot.x}%`, top: `${spot.y}%` }}
          />
        </div>
        <span />
        <div aria-hidden="true" className="flex justify-between text-micro text-sub tabular-nums">
          <span>{t("grades.mine.week", { week: points[0]?.week ?? "" })}</span>
          <span>{t("grades.mine.week", { week: points[last]?.week ?? "" })}</span>
        </div>
      </div>
      <table className="sr-only">
        <caption>{t("grades.mine.trendTitle")}</caption>
        <tbody>
          {points.map((row) => (
            <tr key={row.week}>
              <th scope="row">{t("grades.mine.week", { week: row.week })}</th>
              <td>{number(row.average)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
