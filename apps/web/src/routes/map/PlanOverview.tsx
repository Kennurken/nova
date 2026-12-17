import type { PlanShape } from "@nova/api-client";
import { useLayoutEffect, useRef, type PointerEvent } from "react";
import { contentBounds } from "../../lib/plan/geometry";
import type { PlanViewport } from "../../lib/plan/viewport";
import type { PlaceInfo } from "./PlanShapes";

/** Paper around the floor in the overview, decimetres. */
const MARGIN = 40;

/**
 * The whole floor in a corner with a frame around the part on screen: where am I after
 * moving the plan. Press or drag it to look elsewhere. A mouse shortcut only, hidden from
 * assistive technology: arrows, +/− and 0 on the plan do the same.
 */
export function PlanOverview({
  viewport,
  plan,
  place,
}: {
  viewport: PlanViewport;
  plan: { width: number; height: number; shapes: readonly PlanShape[] };
  place: (shape: PlanShape) => PlaceInfo;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const frameRef = useRef<SVGRectElement>(null);
  const b = contentBounds(plan);
  const box = { x: b.x - MARGIN, y: b.y - MARGIN, w: b.w + MARGIN * 2, h: b.h + MARGIN * 2 };

  // The frame follows the plan straight from the viewport, without a render per move.
  useLayoutEffect(() => {
    const draw = () => {
      const frame = frameRef.current;
      if (!frame) return;
      const seen = viewport.visible;
      const left = Math.max(seen.x, box.x + 2);
      const top = Math.max(seen.y, box.y + 2);
      const right = Math.min(seen.x + seen.w, box.x + box.w - 2);
      const bottom = Math.min(seen.y + seen.h, box.y + box.h - 2);
      frame.setAttribute("x", String(left));
      frame.setAttribute("y", String(top));
      frame.setAttribute("width", String(Math.max(0, right - left)));
      frame.setAttribute("height", String(Math.max(0, bottom - top)));
    };
    draw();
    return viewport.subscribe(draw);
  }, [viewport, box.x, box.y, box.w, box.h]);

  function look(event: PointerEvent<SVGSVGElement>, animated: boolean) {
    const rect = event.currentTarget.getBoundingClientRect();
    viewport.lookAt(
      box.x + ((event.clientX - rect.left) / rect.width) * box.w,
      box.y + ((event.clientY - rect.top) / rect.height) * box.h,
      animated,
    );
  }

  return (
    <svg
      ref={svgRef}
      viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
      aria-hidden="true"
      className="nova-glass nova-overview absolute bottom-12 left-12 hidden w-[10.5rem] cursor-pointer touch-none rounded-lg inset-ring inset-ring-line stack:block"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        look(event, true);
      }}
      onPointerMove={(event) => {
        if (event.buttons & 1) look(event, false);
      }}
    >
      {plan.shapes.map((shape) =>
        shape.kind === "label" ? null : (
          <rect
            key={shape.id}
            x={shape.x + 2}
            y={shape.y + 2}
            width={Math.max(shape.w - 4, 1)}
            height={Math.max(shape.h - 4, 1)}
            rx={4}
            data-status={place(shape).now?.status}
          />
        ),
      )}
      <rect
        ref={frameRef}
        className="nova-overview-frame"
        rx={6}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
