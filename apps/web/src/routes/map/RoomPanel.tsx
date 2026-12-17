import type { RoomOut } from "@nova/api-client";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { animate, prefersReducedMotion } from "../../lib/motion";
import { project } from "../../lib/plan/viewport";
import { minutesOf, type RoomClass, type RoomNow } from "../../lib/roomStatus";
import { StatusChip } from "../../ui/StatusChip";
import "./plan.css";

const NARROW = "(max-width: 899.98px)";

function subscribeNarrow(onChange: () => void) {
  const query = typeof window.matchMedia === "function" ? window.matchMedia(NARROW) : null;
  query?.addEventListener("change", onChange);
  return () => query?.removeEventListener("change", onChange);
}

/** Below the `stack` breakpoint the card is a sheet at the bottom of the screen. */
export function useNarrow(): boolean {
  return useSyncExternalStore(
    subscribeNarrow,
    () => (typeof window.matchMedia === "function" ? window.matchMedia(NARROW).matches : false),
    () => false,
  );
}

export interface RoomDetailsProps {
  room: RoomOut;
  where: string;
  now: RoomNow<RoomClass>;
  /** The room's classes today, in order. */
  classes: readonly RoomClass[];
  /** Minutes since midnight, for "now" and "past". */
  minute: number;
  headingId: string;
  /** Rendered next to the heading: the sheet's close button. */
  close?: ReactNode;
}

/**
 * What a room is doing today (FE8): its plate lights up as it is picked, the status in
 * words, then today's classes with the current one marked "now".
 */
export function RoomDetails({
  room,
  where,
  now,
  classes,
  minute,
  headingId,
  close,
}: RoomDetailsProps) {
  const { t } = useLocale();
  return (
    <div className="grid gap-16">
      {/* Phone: plate, words and close in one row, so the sheet stays low. Wide: the plate
          on its own row, the words under it. */}
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-12">
        <span
          key={room.id}
          className="nova-lit col-start-1 row-start-1 inline-grid min-w-plate place-items-center rounded-md bg-grad-strong px-12 py-10 text-on-signal shadow-glow stack:px-16 stack:py-12"
        >
          <span
            aria-hidden="true"
            className={cx(
              "font-extrabold tabular-nums wrap-anywhere leading-none tracking-[-0.03em]",
              [...room.name].length <= 4
                ? "text-room-plate stack:text-room-plate-large"
                : "text-room-plate",
            )}
          >
            {room.name}
          </span>
        </span>
        <div className="col-start-2 row-start-1 grid gap-6 stack:col-span-3 stack:col-start-1 stack:row-start-2">
          <h2 id={headingId} className="text-section-title font-bold break-words">
            {t("room.plate", { number: room.name })}
          </h2>
          <p className="text-small text-pretty text-sub">{where}</p>
          <StatusChip
            status={now.status}
            {...(now.until ? { until: now.until } : {})}
            className="justify-self-start"
          />
        </div>
        <div className="col-start-3 row-start-1">{close}</div>
      </div>
      <div className="grid gap-8">
        <h3 className="text-small font-semibold text-sub">{t("map.today")}</h3>
        {classes.length === 0 ? (
          <p className="text-small text-sub">{t("map.noClassesToday")}</p>
        ) : (
          <ol className="grid gap-4">
            {classes.map((lesson) => {
              const current = lesson === now.current;
              const mine = lesson.lessons[0];
              const past = minutesOf(lesson.ends_at) <= minute;
              return (
                <li
                  key={`${lesson.starts_at}-${lesson.week_parity}-${lesson.lesson_type}`}
                  aria-current={current ? "time" : undefined}
                  className={cx(
                    "grid grid-cols-[auto_minmax(0,1fr)] gap-12 rounded-md px-10 py-8",
                    current ? "bg-signal-tint inset-ring-2 inset-ring-signal" : "bg-paper",
                    past && "opacity-60",
                  )}
                >
                  <span className="grid min-w-[3.25rem] content-start gap-2 whitespace-nowrap tabular-nums">
                    <span className="text-body font-bold text-ink">{lesson.starts_at}</span>
                    <span className="text-small text-sub">
                      {t("status.until", { time: lesson.ends_at })}
                    </span>
                  </span>
                  <span className="grid min-w-0 content-start gap-2">
                    <span className="text-body font-semibold break-words text-ink">
                      {mine ? mine.subject.name : t(`lessonType.${lesson.lesson_type}`)}
                    </span>
                    <span className="flex flex-wrap items-center gap-x-8 gap-y-2 text-small text-sub">
                      <span>
                        {mine
                          ? lesson.lessons.map((l) => l.group.code).join(", ")
                          : t("map.otherGroup")}
                      </span>
                      {current ? (
                        <span className="rounded-sm bg-signal px-6 py-2 text-micro font-bold text-on-signal">
                          {t("map.nowBadge")}
                        </span>
                      ) : null}
                    </span>
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </div>
  );
}

/**
 * The card's frame: a column at the right on wide screens; below `stack` a sheet at the
 * bottom that slides up, can be pulled down to close (a flick counts: its speed is
 * projected, apple-design) and also closes with its button or Esc. No scrim: the plan
 * stays usable above it.
 */
export function RoomSheet({
  open,
  onClose,
  labelledBy,
  onHeight,
  children,
  empty,
}: {
  open: boolean;
  onClose: () => void;
  labelledBy: string;
  /** Height the sheet covers at the bottom of the screen, 0 when it is a column. */
  onHeight?: (height: number) => void;
  /** The card; gets the close action that slides the sheet away first. */
  children: (close: () => void) => ReactNode;
  /** What the column shows with nothing picked (wide screens only). */
  empty: ReactNode;
}) {
  const narrow = useNarrow();
  const sheetRef = useRef<HTMLElement>(null);
  const drag = useRef<{ startY: number; dy: number; history: { y: number; t: number }[] } | null>(
    null,
  );
  const wasOpen = useRef(false);

  // Slide up when it opens on a phone.
  useLayoutEffect(() => {
    const sheet = sheetRef.current;
    const opening = open && !wasOpen.current;
    wasOpen.current = open;
    if (!narrow || !sheet || !opening) return;
    animate(sheet, [{ transform: "translateY(100%)" }, { transform: "translateY(0)" }], {
      duration: 300,
    });
  }, [open, narrow]);

  useLayoutEffect(() => {
    const sheet = sheetRef.current;
    if (!onHeight) return;
    if (!narrow || !open || !sheet) {
      onHeight(0);
      return;
    }
    const report = () => onHeight(sheet.offsetHeight);
    report();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(report);
    observer.observe(sheet);
    return () => observer.disconnect();
  }, [narrow, open, onHeight]);

  const closeRef = useRef(() => {});
  useLayoutEffect(() => {
    closeRef.current = () => closeAnimated();
  });

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  function closeAnimated(fromY = 0) {
    const sheet = sheetRef.current;
    if (!sheet || prefersReducedMotion()) {
      onClose();
      return;
    }
    const run = animate(
      sheet,
      [{ transform: `translateY(${fromY}px)` }, { transform: "translateY(100%)" }],
      { duration: "exit", fill: "forwards" },
    );
    if (run) run.onfinish = () => onClose();
    else onClose();
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (!narrow) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      startY: event.clientY,
      dy: 0,
      history: [{ y: event.clientY, t: event.timeStamp }],
    };
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current;
    const sheet = sheetRef.current;
    if (!d || !sheet) return;
    const raw = event.clientY - d.startY;
    // Down follows the finger; up resists, the sheet is already as tall as it gets.
    d.dy = raw >= 0 ? raw : -Math.sqrt(-raw) * 2;
    d.history.push({ y: event.clientY, t: event.timeStamp });
    if (d.history.length > 6) d.history.shift();
    sheet.style.transform = `translateY(${d.dy}px)`;
  }

  function onPointerUp() {
    const d = drag.current;
    const sheet = sheetRef.current;
    drag.current = null;
    if (!d || !sheet) return;
    const first = d.history[0];
    const last = d.history.at(-1);
    const dt = first && last ? last.t - first.t : 0;
    const velocity = first && last && dt > 0 ? (last.y - first.y) / dt : 0;
    const resting = d.dy + project(velocity, 0.99);
    sheet.style.transform = "";
    if (resting > sheet.offsetHeight * 0.4) {
      closeAnimated(d.dy);
    } else if (d.dy !== 0) {
      animate(sheet, [{ transform: `translateY(${d.dy}px)` }, { transform: "translateY(0)" }], {
        duration: 260,
      });
    }
  }

  if (narrow && !open) return null;

  return (
    <aside
      ref={sheetRef}
      aria-labelledby={open ? labelledBy : undefined}
      className={cx(
        narrow
          ? "nova-glass nova-sheet fixed inset-x-0 bottom-0 z-30 max-h-[62dvh] overflow-y-auto overscroll-contain rounded-t-[16px] px-16 pt-4 pb-[max(16px,env(safe-area-inset-bottom))] inset-ring inset-ring-line"
          : "sticky top-16 self-start rounded-lg bg-surface p-20 inset-ring inset-ring-line",
      )}
    >
      {narrow ? (
        <div
          aria-hidden="true"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className="-mx-16 mb-8 grid h-24 cursor-grab touch-none place-items-center active:cursor-grabbing"
        >
          <span className="h-4 w-36 rounded-full bg-line-strong" />
        </div>
      ) : null}
      {open ? children(() => (narrow ? closeAnimated() : onClose())) : empty}
    </aside>
  );
}

export function CloseButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="-mt-4 -mr-6 grid size-control shrink-0 place-items-center rounded-md text-[22px] leading-none text-sub transition-[background-color,transform] duration-state hover:bg-paper hover:text-ink focus-visible:outline-2 focus-visible:outline-signal active:scale-[0.94] touch:size-tap"
    >
      <span aria-hidden="true">×</span>
    </button>
  );
}
