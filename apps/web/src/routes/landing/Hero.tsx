import type { RoomOut } from "@nova/api-client";
import { Link } from "@tanstack/react-router";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import type { RoomNow } from "../../lib/roomStatus";
import { buttonClass } from "../../ui/Button";
import { RoomPlate } from "../../ui/RoomPlate";
import { StatusChip, type RoomStatus } from "../../ui/StatusChip";
import { FloorPlan, floorLayout } from "../map/FloorPlan";
import { SITE_WIDTH } from "./Section";

/*
 * Floor 2 of the demo's main building, as the map draws it. Top row along the far wall,
 * bottom row nearest the reader; room 201 sits by the stairs, the way starts at the
 * other end of the corridor. Statuses are fixed: this is a picture of one moment.
 */
const TARGET = "201";
const ROOMS: readonly RoomOut[] = ["202", "204", "206", "201", "203", "205"].map((name) => ({
  id: name,
  name,
  building_id: "demo",
}));
const STATUS: Record<string, RoomStatus> = {
  "202": "busy",
  "204": "free",
  "206": "soon",
  "201": "free",
  "203": "busy",
  "205": "busy",
};
const statusOf = (id: string): RoomNow => ({
  status: STATUS[id] ?? "free",
  until: null,
  current: null,
  next: null,
});

const layout = floorLayout(ROOMS.length);
const door = layout.room(ROOMS.findIndex((room) => room.name === TARGET));
const corridorMid = layout.corridorY + layout.corridorH / 2;
const start = { x: layout.width - layout.pad - 28, y: corridorMid };
/** From the far end of the corridor to the door of 201, in plan units. */
export const ROUTE_PATH = `M ${start.x} ${start.y} H ${door.x + door.w / 2} V ${door.y + 8}`;

/**
 * The first screen (FE1.1): what Nova is in one line, two actions, and the product
 * itself on the right: the real FloorPlan with the way to room 201 and its door plate.
 */
export function Hero() {
  const { t } = useLocale();
  return (
    <section aria-labelledby="hero-title" className="bg-paper">
      <div
        className={cx(
          SITE_WIDTH,
          "grid items-center gap-32 pt-[32px] pb-[56px]",
          "stack:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] stack:gap-48 stack:pt-[72px] stack:pb-[96px]",
        )}
      >
        <div className="grid content-center gap-24">
          <h1 id="hero-title" className="text-display">
            {t("landing.hero.title")}
          </h1>
          <p className="max-w-[34rem] text-lead text-sub">{t("landing.hero.lede")}</p>
          <div className="flex flex-wrap gap-12">
            <a href="#pilot" className={buttonClass("primary")}>
              {t("landing.hero.ctaPilot")}
            </a>
            <Link to="/sign-in" className={buttonClass("secondary")}>
              {t("landing.hero.ctaDemo")}
            </Link>
          </div>
        </div>
        <HeroPlan />
      </div>
    </section>
  );
}

function HeroPlan() {
  const { t } = useLocale();
  return (
    <figure className="grid gap-16">
      <div className="flex items-center gap-16">
        <RoomPlate number={TARGET} size="xl" className="shrink-0" />
        <div className="grid min-w-0 justify-items-start gap-8">
          <p className="text-body font-semibold">{t("landing.hero.planWhere")}</p>
          <StatusChip status="free" until="11:40" />
        </div>
      </div>
      <div className="rounded-lg bg-surface p-8 inset-ring inset-ring-line">
        <FloorPlan
          title={t("landing.hero.planLabel")}
          rooms={ROOMS}
          statusOf={statusOf}
          selectedId={TARGET}
        >
          <path
            d={ROUTE_PATH}
            fill="none"
            strokeWidth={5}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="stroke-signal"
          />
          <circle cx={start.x} cy={start.y} r={9} className="fill-signal" />
          <text
            x={start.x}
            y={start.y - 18}
            textAnchor="end"
            className="fill-ink text-[15px] font-semibold"
          >
            {t("landing.hero.planStart")}
          </text>
        </FloorPlan>
      </div>
    </figure>
  );
}
