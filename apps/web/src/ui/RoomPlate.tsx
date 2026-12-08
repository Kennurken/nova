import type { ReactNode } from "react";
import { cx } from "../lib/cx";
import { useT } from "../lib/i18n";

export interface RoomPlateProps {
  /** Room number as written on the door, for example "312" or "А-104". */
  number: string;
  /** Small line under the number: floor, building. */
  caption?: ReactNode;
  size?: "md" | "lg" | "xl";
  /** The class happening now: the plate turns signal blue. */
  current?: boolean;
  className?: string;
}

/** Room number as a door plate: graphite, heavy tabular numerals. */
export function RoomPlate({
  number,
  caption,
  size = "md",
  current = false,
  className,
}: RoomPlateProps) {
  const t = useT();
  // "1106Б" or "Ғ-1104А" in a narrow timetable column: a longer number gets a smaller
  // face instead of breaking in the middle.
  const length = [...number].length;
  return (
    <span
      className={cx(
        "inline-flex flex-col items-center justify-center rounded-sm text-center",
        size === "md" && "min-w-plate px-8 py-6",
        size === "lg" && "min-w-plate px-16 py-12",
        size === "xl" && "min-w-plate px-20 py-16",
        current ? "bg-signal text-on-signal" : "bg-plate text-on-plate",
        className,
      )}
    >
      <span className="sr-only">{t("room.plate", { number })}</span>{" "}
      <span
        aria-hidden="true"
        className={cx(
          "font-extrabold tabular-nums wrap-anywhere",
          size === "md" && length <= 4 && "text-room-plate",
          size === "md" && length > 4 && length <= 6 && "text-lead leading-none",
          size === "md" && length > 6 && "text-body leading-none",
          size === "lg" && "text-room-plate-large",
          size === "xl" && "text-plate-xl",
        )}
      >
        {number}
      </span>
      {/* Spaces between the parts keep a link's name "Room 102 on map", not "Room 102on map". */}
      {caption ? " " : null}
      {caption ? (
        <span className={cx("mt-4 text-micro", current ? "text-on-signal" : "text-plate-sub")}>
          {caption}
        </span>
      ) : null}
    </span>
  );
}
