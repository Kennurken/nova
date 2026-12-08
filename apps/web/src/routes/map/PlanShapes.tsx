import type { PlanShape } from "@nova/api-client";
import type { KeyboardEvent, ReactNode } from "react";
import { useLocale } from "../../lib/i18n";
import { boundsOf, isPlace, numberSize } from "../../lib/plan/geometry";
import type { RoomNow } from "../../lib/roomStatus";
import "./plan.css";

/** One gradient for the lit plate, referenced by `url(#nova-plan-plate)` in plan.css. */
export function PlanDefs() {
  return (
    <defs>
      <linearGradient id="nova-plan-plate" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" className="nova-plan-stop-a" />
        <stop offset="1" className="nova-plan-stop-b" />
      </linearGradient>
      <pattern id="nova-plan-dots" width="10" height="10" patternUnits="userSpaceOnUse">
        <circle cx="5" cy="5" r="0.55" fill="var(--plan-dot)" />
      </pattern>
    </defs>
  );
}

/** The floor slab under the shapes: a sheet with a 1 m dot grid and the outer walls. */
export function PlanSlab({ shapes }: { shapes: readonly PlanShape[] }) {
  const walls = boundsOf(shapes.filter((s) => s.kind !== "label"));
  if (!walls) return null;
  return (
    <g aria-hidden="true">
      <rect {...walls} className="plan-sheet" />
      <rect {...walls} fill="url(#nova-plan-dots)" />
      <rect {...walls} className="plan-slab" vectorEffect="non-scaling-stroke" />
    </g>
  );
}

/** What a place says about itself on the plan. */
export interface PlaceInfo {
  /** The number on the door ("204"), or null for a place not linked to a room. */
  number: string | null;
  now: RoomNow | null;
}

/** Architectural marks for the floor around the rooms: steps, a lift shaft, a door gap. */
function Symbol({ shape }: { shape: PlanShape }) {
  const { x, y, w, h, kind } = shape;
  if (kind === "stairs") {
    const vertical = h >= w;
    const steps = Math.max(3, Math.floor(((vertical ? h : w) * 0.62) / 5));
    return (
      <g className="plan-symbol" aria-hidden="true">
        {Array.from({ length: steps }, (_, i) => {
          // Steps fill the top three quarters; the bottom keeps the caption clear.
          const t = 0.08 + (0.62 * (i + 1)) / (steps + 1);
          return vertical ? (
            <line
              key={i}
              x1={x + w * 0.12}
              x2={x + w * 0.88}
              y1={y + h * t}
              y2={y + h * t}
              vectorEffect="non-scaling-stroke"
            />
          ) : (
            <line
              key={i}
              y1={y + h * 0.12}
              y2={y + h * 0.88}
              x1={x + w * t}
              x2={x + w * t}
              vectorEffect="non-scaling-stroke"
            />
          );
        })}
      </g>
    );
  }
  if (kind === "elevator") {
    const inset = Math.min(w, h) * 0.18;
    const bottom = h * 0.3;
    return (
      <g className="plan-symbol" aria-hidden="true">
        <rect
          x={x + inset}
          y={y + inset}
          width={w - inset * 2}
          height={h - inset - bottom}
          vectorEffect="non-scaling-stroke"
        />
        <line
          x1={x + inset}
          y1={y + inset}
          x2={x + w - inset}
          y2={y + h - bottom}
          vectorEffect="non-scaling-stroke"
        />
        <line
          x1={x + w - inset}
          y1={y + inset}
          x2={x + inset}
          y2={y + h - bottom}
          vectorEffect="non-scaling-stroke"
        />
      </g>
    );
  }
  return null;
}

/** Name of a non-room shape, drawn in its middle: "Лестница", or a label's own words. */
function Caption({ shape, text }: { shape: PlanShape; text: string }) {
  const size = Math.max(4, Math.min(7, shape.h * 0.28, (shape.w * 1.6) / Math.max(text.length, 1)));
  const cy =
    shape.kind === "stairs" || shape.kind === "elevator"
      ? shape.y + shape.h - size * 0.9
      : shape.y + shape.h / 2 + size * 0.35;
  return (
    <text
      x={shape.x + shape.w / 2}
      y={cy}
      textAnchor="middle"
      fontSize={size}
      className={shape.kind === "label" ? "plan-number" : "plan-caption plan-detail"}
      aria-hidden="true"
    >
      {text}
    </text>
  );
}

export interface PlanShapesProps {
  shapes: readonly PlanShape[];
  place: (shape: PlanShape) => PlaceInfo;
  /** The selected directory room. */
  selectedRoomId?: string | null;
  /** Makes places with a room buttons. */
  onSelect?: (roomId: string) => void;
  /** Which place takes Tab (roving focus); the rest are reached with arrows. */
  focusRoomId?: string | null;
  onPlaceKeyDown?: (event: KeyboardEvent<SVGGElement>, roomId: string) => void;
  /** Extra drawing per shape (the editor's selection handles). */
  decorate?: (shape: PlanShape) => ReactNode;
}

/**
 * Every shape of a floor, in order: the floor around first, then places with their
 * status wash, stripe, number and status word. Shared by the map and the editor.
 */
export function PlanShapes({
  shapes,
  place,
  selectedRoomId = null,
  onSelect,
  focusRoomId = null,
  onPlaceKeyDown,
  decorate,
}: PlanShapesProps) {
  const { t } = useLocale();

  return (
    <>
      {shapes.map((shape) => {
        if (!isPlace(shape)) {
          const text =
            shape.kind === "label"
              ? (shape.label ?? "")
              : (shape.label ?? t(`plan.kind.${shape.kind}`));
          return (
            <g key={shape.id} data-shape={shape.id}>
              <rect
                x={shape.x}
                y={shape.y}
                width={shape.w}
                height={shape.h}
                className="plan-shape"
                data-kind={shape.kind}
                vectorEffect="non-scaling-stroke"
              />
              <Symbol shape={shape} />
              {shape.kind === "corridor" || !text ? null : <Caption shape={shape} text={text} />}
              {decorate?.(shape)}
            </g>
          );
        }

        const info = place(shape);
        const status = info.now?.status;
        const selected = shape.room_id !== null && shape.room_id === selectedRoomId;
        const number = info.number ?? "";
        const size = numberSize(shape, number || "000");
        const pad = Math.min(6, shape.w * 0.08);
        const stripe = Math.max(2, Math.min(3, shape.h * 0.05));
        const caption = shape.kind === "hall" ? (shape.label ?? t("plan.kind.hall")) : shape.label;
        const statusText = info.now
          ? `${t(`status.${info.now.status}`)}${info.now.until ? ` ${t("status.until", { time: info.now.until })}` : ""}`
          : null;
        // Status words fit the room's width: long Kazakh phrases get smaller, never spill out.
        const room = shape.w - pad * 2;
        const small = Math.max(
          2.5,
          Math.min(8, size * 0.4, room / Math.max((statusText ?? "").length * 0.56, 1)),
        );
        const plateW = Math.min(shape.w - pad * 2, number.length * size * 0.66 + size * 0.7);
        const plateH = size * 1.28;
        const interactive = Boolean(onSelect && shape.room_id);
        // The name says every word drawn on the room in the same order (WCAG 2.5.3, so
        // "click 104" works by voice), after the kind for an unnamed room.
        const label = [
          shape.kind === "room" || !caption ? t(`plan.kind.${shape.kind}`) : null,
          number || null,
          statusText,
          caption,
        ]
          .filter(Boolean)
          .join(", ");

        return (
          <g
            key={shape.id}
            data-shape={shape.id}
            {...(interactive && shape.room_id
              ? {
                  role: "button",
                  tabIndex: shape.room_id === focusRoomId ? 0 : -1,
                  "aria-pressed": selected,
                  "aria-label": label,
                  className: "plan-hit",
                  "data-room": shape.room_id,
                  onClick: () => shape.room_id && onSelect?.(shape.room_id),
                  onKeyDown: (event: KeyboardEvent<SVGGElement>) => {
                    if (!shape.room_id) return;
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onSelect?.(shape.room_id);
                    }
                    onPlaceKeyDown?.(event, shape.room_id);
                  },
                }
              : { "aria-hidden": !decorate })}
          >
            <rect
              x={shape.x}
              y={shape.y}
              width={shape.w}
              height={shape.h}
              className="plan-shape plan-place"
              data-status={status}
              data-selected={selected || undefined}
              vectorEffect="non-scaling-stroke"
            />
            {status ? (
              <rect
                x={shape.x}
                y={shape.y}
                width={shape.w}
                height={stripe}
                className="plan-stripe"
                data-status={status}
              />
            ) : null}
            {selected && number ? (
              <g key={`lit-${shape.room_id}`}>
                <rect
                  x={shape.x}
                  y={shape.y}
                  width={shape.w}
                  height={shape.h}
                  className="plan-ring"
                  vectorEffect="non-scaling-stroke"
                />
                <rect
                  x={shape.x + pad - size * 0.3}
                  y={shape.y + stripe + pad * 0.6}
                  width={plateW}
                  height={plateH}
                  rx={Math.min(2, size * 0.12)}
                  className="plan-plate"
                />
              </g>
            ) : null}
            {number ? (
              <text
                x={shape.x + pad + (selected ? size * 0.05 : 0)}
                y={shape.y + stripe + pad * 0.6 + size * 1.0}
                fontSize={size}
                className={selected ? "plan-number plan-plate-number" : "plan-number"}
                aria-hidden="true"
              >
                {number}
              </text>
            ) : null}{" "}
            {statusText ? (
              <text
                x={shape.x + pad}
                y={shape.y + stripe + pad * 0.6 + plateH + small * 1.3}
                fontSize={small}
                className="plan-status plan-detail"
                aria-hidden="true"
                data-status={status}
                fontWeight={600}
              >
                {statusText}
              </text>
            ) : null}{" "}
            {caption ? (
              <text
                x={shape.x + pad}
                y={shape.y + shape.h - pad}
                fontSize={Math.max(2.5, Math.min(6, room / Math.max(caption.length * 0.56, 1)))}
                className="plan-caption plan-detail"
                aria-hidden="true"
              >
                {caption}
              </text>
            ) : null}
            {decorate?.(shape)}
          </g>
        );
      })}
    </>
  );
}
