import { useEffect, useState } from "react";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { minutesOf, type RoomClass } from "../../lib/roomStatus";

export const DAY_START = 8 * 60;
export const DAY_END = 20 * 60;
const STEP = 10;
/** One step of the day per tick: the whole day takes about nine seconds. */
const TICK_MS = 125;

export const hhmm = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** Rooms taken at each step of the day, 0–1 of the busiest moment. */
export function dayLoad(classes: readonly RoomClass[]): number[] {
  const counts: number[] = [];
  for (let at = DAY_START; at < DAY_END; at += STEP) {
    const taken = new Set(
      classes
        .filter((c) => minutesOf(c.starts_at) <= at && at < minutesOf(c.ends_at))
        .map((c) => c.room.id),
    );
    counts.push(taken.size);
  }
  const peak = Math.max(...counts, 1);
  return counts.map((count) => count / peak);
}

/**
 * The day under the plan (DF13): how full the building is hour by hour, and a slider that
 * shows every room's status at that time. `null` is "now" and keeps following the clock.
 */
export function DayScrubber({
  classes,
  now,
  value,
  onChange,
}: {
  /** The building's classes today. */
  classes: readonly RoomClass[];
  now: number;
  value: number | null;
  onChange: (minutes: number | null) => void;
}) {
  const { t } = useLocale();
  const [playing, setPlaying] = useState(false);
  const shown = Math.min(Math.max(value ?? now, DAY_START), DAY_END);
  const load = dayLoad(classes);
  const at = (shown - DAY_START) / (DAY_END - DAY_START);

  useEffect(() => {
    if (!playing) return;
    const id = setTimeout(() => {
      if (shown + STEP >= DAY_END) setPlaying(false);
      onChange(Math.min(shown - (shown % STEP) + STEP, DAY_END));
    }, TICK_MS);
    return () => clearTimeout(id);
  }, [playing, shown, onChange]);

  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-12 rounded-lg bg-surface px-12 py-10 inset-ring inset-ring-line">
      <button
        type="button"
        aria-label={t(playing ? "map.dayPause" : "map.dayPlay")}
        title={t(playing ? "map.dayPause" : "map.dayPlay")}
        onClick={() => {
          if (!playing && shown >= DAY_END) onChange(DAY_START);
          else if (!playing && value === null) onChange(DAY_START);
          setPlaying(!playing);
        }}
        className="grid size-control place-items-center rounded-full bg-signal text-on-signal transition-transform duration-state focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal active:scale-[0.94] touch:size-tap"
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          {playing ? (
            <path d="M4 3h3v10H4zM9 3h3v10H9z" />
          ) : (
            <path d="M5 2.8v10.4a.6.6 0 0 0 .9.5l8-5.2a.6.6 0 0 0 0-1l-8-5.2a.6.6 0 0 0-.9.5z" />
          )}
        </svg>
      </button>
      <div className="relative min-w-0">
        <div aria-hidden="true" className="flex h-24 items-end gap-2">
          {load.map((share, i) => (
            <span
              key={i}
              className={cx(
                "flex-1 rounded-[1px] transition-colors duration-state",
                (i + 0.5) / load.length <= at ? "bg-signal" : "bg-line-strong",
              )}
              style={{ height: `${8 + share * 92}%` }}
            />
          ))}
        </div>
        <input
          type="range"
          min={DAY_START}
          max={DAY_END}
          step={STEP}
          value={shown - (shown % STEP)}
          aria-label={t("map.dayLabel")}
          aria-valuetext={hhmm(shown)}
          onChange={(event) => {
            setPlaying(false);
            onChange(Number(event.target.value));
          }}
          className="nova-range absolute inset-x-0 top-0 h-full w-full"
        />
        <div
          aria-hidden="true"
          className="mt-4 flex justify-between text-micro text-sub tabular-nums"
        >
          {[8, 11, 14, 17, 20].map((hour) => (
            <span key={hour} className={hour % 2 ? "hidden phone:inline" : undefined}>
              {hhmm(hour * 60)}
            </span>
          ))}
        </div>
      </div>
      <button
        type="button"
        aria-pressed={value === null}
        onClick={() => {
          setPlaying(false);
          onChange(null);
        }}
        className={cx(
          "grid min-h-control min-w-[4.75rem] place-items-center rounded-md px-8 transition-colors duration-state touch:min-h-tap",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal",
          value === null ? "bg-signal-tint text-signal" : "bg-muted text-ink hover:bg-paper",
        )}
      >
        <span className="text-body leading-tight font-bold tabular-nums">{hhmm(value ?? now)}</span>
        <span className="text-micro leading-tight font-semibold">
          {t(value === null ? "map.dayNow" : "map.dayBack")}
        </span>
      </button>
    </div>
  );
}
