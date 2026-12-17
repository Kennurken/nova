import type { PlanShape } from "@nova/api-client";
import type { KeyboardEvent, ReactNode } from "react";
import { useLocale } from "../../lib/i18n";
import { boundsOf, isPlace, numberSize } from "../../lib/plan/geometry";
import type { RoomNow } from "../../lib/roomStatus";
import { PlanGlyph, doorOf, furniturePath, glyphOf } from "./PlanArt";
import type { RoomUse } from "./roomUse";
import "./plan.css";

/** One gradient for the lit plate, referenced by `url(#nova-plan-plate)` in plan.css. */
export function PlanDefs() {
  return (
    <defs>
      <linearGradient id="nova-plan-plate" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" className="nova-plan-stop-a" />
        <stop offset="1" className="nova-plan-stop-b" />
      </linearGradient>
      <pattern id="nova-plan-dots" width="20" height="20" patternUnits="userSpaceOnUse">
        <circle cx="10" cy="10" r="0.9" fill="var(--plan-dot)" />
      </pattern>
    </defs>
  );
}

/** How far the ground's dots reach around the plan, decimetres: past any panel's edge. */
const GROUND = 4000;

/** The ground the building stands on. It moves with the plan, so a drag is felt anywhere. */
export function PlanGround() {
  return (
    <rect
      x={-GROUND}
      y={-GROUND}
      width={GROUND * 2}
      height={GROUND * 2}
      fill="url(#nova-plan-dots)"
      aria-hidden="true"
    />
  );
}

/** The floor slab under the shapes: its thickness, and the walls showing between rooms. */
export function PlanSlab({ shapes }: { shapes: readonly PlanShape[] }) {
  const walls = boundsOf(shapes.filter((s) => s.kind !== "label"));
  if (!walls) return null;
  const slab = { x: walls.x - 3, y: walls.y - 3, width: walls.w + 6, height: walls.h + 6, rx: 5 };
  return (
    <g aria-hidden="true">
      <rect {...slab} y={slab.y + 6} className="plan-depth" />
      <rect {...slab} className="plan-slab" />
    </g>
  );
}

/** What a place says about itself on the plan. */
export interface PlaceInfo {
  /** The number on the door ("204"), or null for a place not linked to a room. */
  number: string | null;
  now: RoomNow | null;
  /** What is taught there, for the furniture and the icon. */
  use?: RoomUse | null;
}

/** Half of the wall between two rooms, decimetres. */
const WALL = 1.25;
const inner = (shape: PlanShape) => ({
  x: shape.x + WALL,
  y: shape.y + WALL,
  width: Math.max(shape.w - WALL * 2, 0.5),
  height: Math.max(shape.h - WALL * 2, 0.5),
});

/** Stairs, a lift, toilets, the entrance: a glyph with its name under it. */
function Service({ shape, text }: { shape: PlanShape; text: string }) {
  const glyph = glyphOf(shape.kind, null);
  const size = Math.min(20, shape.w * 0.5, shape.h * 0.4);
  const words = Math.max(
    3.5,
    Math.min(6.5, shape.h * 0.2, (shape.w * 1.6) / Math.max(text.length, 1)),
  );
  const cx = shape.x + shape.w / 2;
  const cy = shape.y + shape.h / 2;
  return (
    <>
      {glyph ? (
        <PlanGlyph name={glyph} cx={cx} cy={cy - words * 0.8} size={size} className="plan-glyph" />
      ) : null}
      <text
        x={cx}
        y={glyph ? cy + size / 2 + words * 0.8 : cy + words * 0.35}
        textAnchor="middle"
        fontSize={words}
        className={shape.kind === "label" ? "plan-number" : "plan-caption plan-detail"}
        aria-hidden="true"
      >
        {text}
      </text>
    </>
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
                {...(shape.kind === "corridor" || shape.kind === "entrance"
                  ? { x: shape.x, y: shape.y, width: shape.w, height: shape.h }
                  : { ...inner(shape), rx: 2 })}
                className="plan-shape"
                data-kind={shape.kind}
              />
              {shape.kind === "corridor" || !text ? null : <Service shape={shape} text={text} />}
              {decorate?.(shape)}
            </g>
          );
        }

        const info = place(shape);
        const status = info.now?.status;
        const selected = shape.room_id !== null && shape.room_id === selectedRoomId;
        const number = info.number ?? "";
        const size = numberSize(shape, number || "000") * 0.86;
        const pad = Math.min(8, shape.w * 0.09);
        const caption = shape.kind === "hall" ? (shape.label ?? t("plan.kind.hall")) : shape.label;
        const statusText = info.now
          ? `${t(`status.${info.now.status}`)}${info.now.until ? ` ${t("status.until", { time: info.now.until })}` : ""}`
          : null;
        const use = shape.kind === "hall" ? "lecture" : (info.use ?? null);
        const glyph = glyphOf(shape.kind, use);
        const chip = Math.min(9, shape.w * 0.11, shape.h * 0.14);
        const door = doorOf(shape, shapes);
        // Status words fit the room's width: long Kazakh phrases get smaller, never spill out.
        const room = shape.w - pad * 2;
        const small = Math.max(
          2.5,
          Math.min(7, size * 0.4, room / Math.max((statusText ?? "").length * 0.56, 1)),
        );
        const plateW = Math.min(shape.w - pad * 2, number.length * size * 0.66 + size * 0.7);
        const plateH = size * 1.28;
        const numberY = shape.y + pad * 0.9;
        const statusY = numberY + plateH + small * 1.35;
        const captionSize = Math.max(
          2.5,
          Math.min(6, room / Math.max((caption ?? "").length * 0.56, 1)),
        );
        const furnitureY = statusY + (caption ? captionSize * 1.4 : 0) + 6;
        const furniture = use
          ? furniturePath(use, {
              x: shape.x + pad,
              y: furnitureY,
              w: shape.w * 0.78 - pad - 5,
              h: shape.y + shape.h - 6 - furnitureY,
            })
          : "";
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
              {...inner(shape)}
              rx={2}
              className="plan-shape plan-place"
              data-status={status}
              data-selected={selected || undefined}
              vectorEffect="non-scaling-stroke"
            />
            {furniture ? (
              <path d={furniture} className="plan-furniture plan-detail" aria-hidden="true" />
            ) : null}
            {door ? (
              <g aria-hidden="true">
                <path d={door.gap} className="plan-door-gap" />
                <path d={door.leaf} className="plan-door" />
              </g>
            ) : null}
            {glyph ? (
              <g className="plan-chip" data-status={status} aria-hidden="true">
                <circle cx={shape.x + shape.w - pad - chip} cy={shape.y + pad + chip} r={chip} />
                <PlanGlyph
                  name={glyph}
                  cx={shape.x + shape.w - pad - chip}
                  cy={shape.y + pad + chip}
                  size={chip * 1.2}
                  className="plan-chip-glyph"
                />
              </g>
            ) : null}
            {selected && number ? (
              <g key={`lit-${shape.room_id}`}>
                <rect
                  {...inner(shape)}
                  rx={2}
                  className="plan-ring"
                  vectorEffect="non-scaling-stroke"
                />
                <rect
                  x={shape.x + pad - size * 0.3}
                  y={numberY}
                  width={plateW}
                  height={plateH}
                  rx={size * 0.2}
                  className="plan-plate"
                />
              </g>
            ) : null}
            {number ? (
              <text
                x={shape.x + pad + (selected ? size * 0.05 : 0)}
                y={numberY + size}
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
                y={statusY}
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
                y={statusText ? statusY + captionSize * 1.4 : statusY}
                fontSize={captionSize}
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
