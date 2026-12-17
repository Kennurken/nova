import type { PlanShape } from "@nova/api-client";
import {
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type Ref,
} from "react";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { animate, prefersReducedMotion } from "../../lib/motion";
import { contentBounds } from "../../lib/plan/geometry";
import { PlanViewport } from "../../lib/plan/viewport";
import { PlanOverview } from "./PlanOverview";
import { PlanDefs, PlanGround, PlanShapes, PlanSlab, type PlaceInfo } from "./PlanShapes";

/** Below this many pixels per decimetre the small words on rooms are hidden. */
const DETAIL_SCALE = 1.15;

export interface MapCanvasHandle {
  /** Bring a room into the middle with a short glide (instant under reduced motion). */
  centerOnRoom: (roomId: string, animated?: boolean) => void;
  /** Glide to a room only if it is not already wholly on screen (keyboard focus). */
  revealRoom: (roomId: string) => void;
  /** Pixels of the panel's bottom hidden under the phone's sheet. */
  setBottomInset: (pixels: number) => void;
  fit: () => void;
}

export interface MapCanvasProps {
  title: string;
  plan: { width: number; height: number; shapes: readonly PlanShape[] };
  /** Changes when another floor or building is shown: the plan refits and slides in. */
  floorKey: string;
  /** +1 going up a floor, -1 going down, 0 another building. */
  direction: number;
  place: (shape: PlanShape) => PlaceInfo;
  selectedRoomId: string | null;
  focusRoomId: string | null;
  onSelect: (roomId: string) => void;
  onPlaceKeyDown?: (event: KeyboardEvent<SVGGElement>, roomId: string) => void;
  className?: string;
  ref?: Ref<MapCanvasHandle>;
}

/**
 * The floor plan in a panel: fitted whole on open, moved with a finger or the mouse,
 * zoomed with a pinch, Ctrl + wheel, the +/− buttons or keys (WCAG 2.5.7: every drag
 * has a button or key). The plan's group gets its transform from `PlanViewport`
 * directly, so moving it never re-renders React.
 */
export function MapCanvas({
  title,
  plan,
  floorKey,
  direction,
  place,
  selectedRoomId,
  focusRoomId,
  onSelect,
  onPlaceKeyDown,
  className,
  ref,
}: MapCanvasProps) {
  const { t, locale } = useLocale();
  const frameRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const viewRef = useRef<SVGGElement>(null);
  const floorRef = useRef<SVGGElement>(null);
  const [viewport] = useState(
    () => new PlanViewport({ reduced: prefersReducedMotion, wheel: "pan" }),
  );
  const zoom = useSyncExternalStore(
    (onChange) => viewport.subscribe(onChange),
    () => Math.round(viewport.zoom * 100),
    () => 100,
  );

  const shapesRef = useRef(plan.shapes);
  useLayoutEffect(() => {
    shapesRef.current = plan.shapes;
  });

  // Size: follow the frame; the plan keeps its place relative to "whole floor".
  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const measure = () => viewport.setSize(frame.clientWidth, frame.clientHeight);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [viewport]);

  useLayoutEffect(() => {
    const svg = svgRef.current;
    const group = viewRef.current;
    if (!svg || !group) return;
    viewport.setRenderer(({ x, y, k }) => {
      group.setAttribute("transform", `translate(${x} ${y}) scale(${k})`);
      svg.setAttribute("data-detail", k < DETAIL_SCALE ? "far" : "near");
    });
    return viewport.attach(svg);
  }, [viewport]);

  // Another floor: fit it, and let it arrive from the direction of travel.
  const bounds = contentBounds(plan);
  const boundsKey = `${floorKey}:${bounds.x}:${bounds.y}:${bounds.w}:${bounds.h}`;
  const shownKey = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (shownKey.current === boundsKey) return;
    const first = shownKey.current === null;
    const sameFloor = shownKey.current?.startsWith(`${floorKey}:`) ?? false;
    shownKey.current = boundsKey;
    viewport.setContent(bounds, !sameFloor);
    if (first || sameFloor || !floorRef.current) return;
    const shift = direction === 0 ? 0 : -direction * 16;
    animate(
      floorRef.current,
      [
        { opacity: 0, transform: `translateY(${shift}px)` },
        { opacity: 1, transform: "translateY(0)" },
      ],
      { duration: "enter" },
    );
  });

  useImperativeHandle(
    ref,
    () => ({
      centerOnRoom(roomId, animated = true) {
        const shape = shapesRef.current.find((s) => s.room_id === roomId);
        if (shape) viewport.centerOn(shape, animated);
      },
      revealRoom(roomId) {
        const shape = shapesRef.current.find((s) => s.room_id === roomId);
        if (shape && !viewport.shows(shape)) viewport.centerOn(shape, true);
      },
      setBottomInset: (pixels) => viewport.setBottomInset(pixels),
      fit: () => viewport.fit(),
    }),
    [viewport],
  );

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const onFrame = event.target === frameRef.current;
    const step = 60;
    const keys: Record<string, () => void> = {
      "+": () => viewport.zoomBy(1.4),
      "=": () => viewport.zoomBy(1.4),
      "-": () => viewport.zoomBy(1 / 1.4),
      "0": () => viewport.fit(),
    };
    if (onFrame) {
      Object.assign(keys, {
        ArrowLeft: () => viewport.panBy(step, 0, true),
        ArrowRight: () => viewport.panBy(-step, 0, true),
        ArrowUp: () => viewport.panBy(0, step, true),
        ArrowDown: () => viewport.panBy(0, -step, true),
      });
    }
    const action = keys[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  }

  return (
    <div
      className={cx(
        "relative isolate overflow-hidden rounded-lg bg-grad-tile inset-ring inset-ring-line",
        className,
      )}
    >
      <div
        ref={frameRef}
        onDoubleClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          viewport.zoomBy(1.8, event.clientX - box.left, event.clientY - box.top);
        }}
        tabIndex={0}
        role="region"
        aria-label={title}
        aria-describedby="nova-map-hint"
        onKeyDown={onKeyDown}
        className="absolute inset-0 cursor-grab outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-signal active:cursor-grabbing"
      >
        <svg ref={svgRef} className="nova-plan block size-full" data-detail="near">
          <PlanDefs />
          <g ref={viewRef}>
            <PlanGround />
            <g ref={floorRef} key={floorKey}>
              <PlanSlab shapes={plan.shapes} />
              <PlanShapes
                shapes={plan.shapes}
                place={place}
                selectedRoomId={selectedRoomId}
                focusRoomId={focusRoomId}
                onSelect={onSelect}
                {...(onPlaceKeyDown ? { onPlaceKeyDown } : {})}
              />
            </g>
          </g>
        </svg>
      </div>
      <p id="nova-map-hint" className="sr-only">
        {t("map.canvasHint")}
      </p>
      <PlanOverview viewport={viewport} plan={plan} place={place} />
      <div className="nova-glass absolute right-12 bottom-12 flex flex-col overflow-hidden rounded-lg inset-ring inset-ring-line">
        <ZoomButton label={t("map.zoomIn")} onClick={() => viewport.zoomBy(1.4)}>
          +
        </ZoomButton>
        <ZoomButton label={t("map.zoomOut")} onClick={() => viewport.zoomBy(1 / 1.4)}>
          −
        </ZoomButton>
        <button
          type="button"
          onClick={() => viewport.fit()}
          aria-label={`${t("map.fit")}, ${t("map.zoomLevel", { percent: zoom })}`}
          className="min-h-control min-w-control touch:min-h-tap touch:min-w-tap border-t border-line px-6 text-small font-semibold text-ink tabular-nums transition-colors duration-state hover:bg-paper focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-signal active:scale-[0.97]"
        >
          {new Intl.NumberFormat(locale, { style: "percent" }).format(zoom / 100)}
        </button>
      </div>
    </div>
  );
}

function ZoomButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="grid min-h-control min-w-control touch:min-h-tap touch:min-w-tap place-items-center border-t border-line text-[20px] leading-none font-semibold text-ink transition-[background-color,transform] duration-state first:border-t-0 hover:bg-paper focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-signal active:scale-[0.94]"
    >
      <span aria-hidden="true">{children}</span>
    </button>
  );
}
