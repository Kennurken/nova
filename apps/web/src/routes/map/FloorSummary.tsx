import type { RoomOut } from "@nova/api-client";
import { useLocale } from "../../lib/i18n";
import type { RoomNow } from "../../lib/roomStatus";
import { StatusChip } from "../../ui/StatusChip";

/** What the side column shows with no room picked: the floor's rooms, free ones first. */
export function FloorSummary({
  floor,
  rooms,
  statusOf,
  onSelect,
}: {
  floor: number;
  rooms: readonly RoomOut[];
  statusOf: (roomId: string) => RoomNow;
  onSelect: (roomId: string) => void;
}) {
  const { t } = useLocale();
  const order = { free: 0, soon: 1, busy: 2 } as const;
  const rows = rooms
    .map((room) => ({ room, now: statusOf(room.id) }))
    .sort(
      (a, b) =>
        order[a.now.status] - order[b.now.status] ||
        a.room.name.localeCompare(b.room.name, undefined, { numeric: true }),
    );
  const free = rows.filter((row) => row.now.status === "free").length;
  return (
    <div className="grid gap-12">
      <div className="grid gap-2">
        <h2 className="text-section-title font-bold">{t("room.floor", { floor })}</h2>
        <p className="text-small text-sub tabular-nums">
          {t("map.freeOf", { free, total: rows.length })}
        </p>
      </div>
      <ul className="-mx-8 grid gap-2">
        {rows.map(({ room, now }) => (
          <li key={room.id}>
            <button
              type="button"
              onClick={() => onSelect(room.id)}
              className="flex min-h-control w-full items-center justify-between gap-12 rounded-md px-8 py-4 text-left transition-colors duration-state hover:bg-paper focus-visible:outline-2 focus-visible:outline-signal active:scale-[0.99] touch:min-h-tap"
            >
              <span className="text-lead font-extrabold tabular-nums">{room.name}</span>
              <StatusChip status={now.status} {...(now.until ? { until: now.until } : {})} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
