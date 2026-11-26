import type { ComponentType, SVGProps } from "react";
import { cx } from "../lib/cx";
import { useT } from "../lib/i18n";
import { StatusBusyIcon, StatusFreeIcon, StatusSoonIcon } from "./icons";

export type RoomStatus = "free" | "soon" | "busy";

const look: Record<
  RoomStatus,
  { icon: ComponentType<SVGProps<SVGSVGElement>>; iconClass: string; textClass: string }
> = {
  free: { icon: StatusFreeIcon, iconClass: "text-free", textClass: "text-free-text" },
  soon: { icon: StatusSoonIcon, iconClass: "text-soon", textClass: "text-soon-text" },
  busy: { icon: StatusBusyIcon, iconClass: "text-busy", textClass: "text-busy" },
};

export interface StatusChipProps {
  status: RoomStatus;
  /** Time the status changes, for example "14:20". */
  until?: string;
  className?: string;
}

/** Room status: a distinct shape plus a word, never colour alone. */
export function StatusChip({ status, until, className }: StatusChipProps) {
  const t = useT();
  const { icon: Icon, iconClass, textClass } = look[status];
  return (
    <span
      className={cx(
        "inline-flex max-w-full items-center gap-6 rounded-sm border border-line bg-surface px-8 py-4 text-small font-medium",
        textClass,
        className,
      )}
    >
      <Icon className={cx("shrink-0", iconClass)} />
      <span>{t(`status.${status}` as const)}</span>
      {until ? (
        <span className="font-normal text-sub tabular-nums">
          {t("status.until", { time: until })}
        </span>
      ) : null}
    </span>
  );
}
