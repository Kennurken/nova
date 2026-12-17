import type { RoomOut } from "@nova/api-client";
import type { KeyboardEvent, ReactNode } from "react";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import type { RoomClass, RoomNow } from "../../lib/roomStatus";

const ROOM_W = 180;
const ROOM_H = 150;
const CORRIDOR_H = 72;
const STAIRS_W = 96;
const PAD = 16;

const STATUS_FILL = {
  free: "fill-free",
  soon: "fill-soon",
  busy: "fill-busy",
} as const;

export interface FloorPlanProps {
  title: string;
  rooms: readonly RoomOut[];
  statusOf: (roomId: string) => RoomNow<RoomClass>;
  selectedId: string | null;
  /** Without it the plan is a picture (`role="img"`): rooms are not buttons. */
  onSelect?: (roomId: string) => void;
  /** Drawn over the rooms, in the plan's own coordinates (see `floorLayout`). */
  children?: ReactNode;
}

/** Where everything sits on a plan of `count` rooms: the same numbers FloorPlan draws with. */
export function floorLayout(count: number) {
  const perRow = Math.max(1, Math.ceil(count / 2));
  const corridorY = PAD + ROOM_H;
  return {
    width: PAD * 2 + STAIRS_W + perRow * ROOM_W,
    height: PAD * 2 + ROOM_H * 2 + CORRIDOR_H,
    corridorY,
    corridorH: CORRIDOR_H,
    pad: PAD,
    room(index: number) {
      const top = index < perRow;
      const column = top ? index : index - perRow;
      return {
        top,
        x: PAD + STAIRS_W + column * ROOM_W,
        y: top ? PAD : corridorY + CORRIDOR_H,
        w: ROOM_W,
        h: ROOM_H,
      };
    },
  };
}

/**
 * One floor as a static schematic (DEMO-U4): rooms in two rows along a corridor, the
 * stairs at the left end. Not to scale — the floor plans themselves come with B6/U5.
 * Each room is a keyboard-reachable button with its number and status in its name;
 * colour is never the only signal, the status word is in the side panel too.
 */
export function FloorPlan({
  title,
  rooms,
  statusOf,
  selectedId,
  onSelect,
  children,
}: FloorPlanProps) {
  const { t } = useLocale();
  const layout = floorLayout(rooms.length);
  const { width, height, corridorY } = layout;

  function onKey(event: KeyboardEvent<SVGGElement>, roomId: string) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect?.(roomId);
    }
  }

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role={onSelect ? "group" : "img"}
      aria-label={title}
      className="block h-auto w-full"
    >
      <rect
        x={PAD}
        y={corridorY}
        width={width - PAD * 2}
        height={CORRIDOR_H}
        className="fill-plan-corridor"
      />
      <g aria-hidden="true">
        <rect
          x={PAD + 3}
          y={PAD + 3}
          width={STAIRS_W - 6}
          height={ROOM_H - 6}
          className="fill-paper stroke-plan-wall"
          strokeWidth={2}
        />
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <line
            key={i}
            x1={PAD + 12}
            x2={PAD + STAIRS_W - 12}
            y1={PAD + 24 + i * 18}
            y2={PAD + 24 + i * 18}
            className="stroke-plan-wall"
            strokeWidth={1.5}
          />
        ))}
        <text
          x={PAD + STAIRS_W / 2}
          y={corridorY + CORRIDOR_H / 2 + 5}
          textAnchor="middle"
          className="fill-sub text-[14px]"
        >
          {t("map.stairs")}
        </text>
      </g>
      {rooms.map((room, index) => {
        const { top, x, y } = layout.room(index);
        const now = statusOf(room.id);
        const selected = room.id === selectedId;
        return (
          <g
            key={room.id}
            {...(onSelect
              ? {
                  role: "button",
                  tabIndex: 0,
                  "aria-pressed": selected,
                  "aria-label": `${t("room.plate", { number: room.name })}, ${t(`status.${now.status}`)}`,
                  onClick: () => onSelect(room.id),
                  onKeyDown: (event: KeyboardEvent<SVGGElement>) => onKey(event, room.id),
                  className: "group cursor-pointer outline-none",
                }
              : { "aria-hidden": true, className: "group" })}
          >
            <rect
              x={x + 3}
              y={y + 3}
              width={ROOM_W - 6}
              height={ROOM_H - 6}
              rx={2}
              strokeWidth={selected ? 4 : 2}
              className={cx(
                "transition-[fill] duration-150",
                selected
                  ? "fill-signal-tint stroke-signal"
                  : cx("fill-surface stroke-plan-wall", onSelect && "group-hover:fill-paper"),
                "group-focus-visible:stroke-signal",
              )}
            />
            <rect
              x={x + 3}
              y={top ? y + ROOM_H - 11 : y + 3}
              width={ROOM_W - 6}
              height={8}
              className={STATUS_FILL[now.status]}
            />
            <text
              x={x + 20}
              y={y + (top ? 58 : 66)}
              className="fill-ink text-[34px] font-extrabold tabular-nums"
            >
              {room.name}
            </text>
            {now.current?.lessons[0] ? (
              <text x={x + 20} y={y + (top ? 88 : 96)} className="fill-sub text-[15px]">
                {now.current.lessons[0].group.code}
              </text>
            ) : null}
          </g>
        );
      })}
      {children ? <g aria-hidden="true">{children}</g> : null}
    </svg>
  );
}
