import type { RoomOut } from "@nova/api-client";
import { Link } from "@tanstack/react-router";
import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { withReload } from "../../lib/chunkReload";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { motion } from "@nova/ui-tokens";
import { animate, prefersReducedMotion } from "../../lib/motion";
import { useNarrow } from "../../lib/useNarrow";
import type { RoomClass, RoomNow } from "../../lib/roomStatus";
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
const statusOf = (id: string): RoomNow<RoomClass> => ({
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

const ParticleStage = lazy(withReload(() => import("../../ui/ParticleStage")));

/**
 * The first screen (FE1.1, DF16, DF17): what Nova is in one line, two actions, and the N
 * made of dots that part around the cursor and turn into what a student finds in Nova. The
 * strip on a phone is wide and low, so there it starts from the whole name. Under them the product itself: the real FloorPlan with
 * the way to room 201 and its door plate.
 */
export function Hero() {
  const { t } = useLocale();
  const narrow = useNarrow();
  const words = [
    narrow ? t("app.name") : "N",
    t("nav.schedule"),
    t("nav.map"),
    t("particles.grades"),
    t("particles.group"),
  ];
  return (
    <section aria-labelledby="hero-title" className="bg-paper">
      <div
        className={cx(
          SITE_WIDTH,
          "grid items-center gap-24 pt-[20px] pb-[48px]",
          "stack:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] stack:gap-48 stack:pt-[32px] stack:pb-[48px]",
        )}
      >
        <div className="h-[9.5rem] stack:order-2 stack:h-[min(31rem,62dvh)]">
          <Suspense fallback={null}>
            <ParticleStage words={words} dots={4000} className="size-full" />
          </Suspense>
        </div>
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
      </div>
      <div className={cx(SITE_WIDTH, "pb-[64px] stack:pb-[96px]")}>
        <HeroPlan />
      </div>
    </section>
  );
}

/** The route starts once the page has painted, so the first frame is calm. */
const DRAW_DELAY = 150;
/** How often the moment replays while on screen, so it reads as live, not a screenshot. */
const LOOP_MS = 7000;

/**
 * The landing's directed moment (FE1.4, LND-051): the way to 201 draws itself along the
 * corridor, a ring pings the start, the door plate "switches on" just before the line
 * arrives, and the status comes last. It plays once the plan is on screen at load, and
 * then keeps replaying every `LOOP_MS` for as long as the plan stays on screen (Ken,
 * #standup 2026-12-18: the static plan read as a screenshot, not the product). Under
 * reduced motion it never starts; the end state is the markup itself either way, so
 * nothing depends on the animation.
 */
function useRouteMoment() {
  const figure = useRef<HTMLElement>(null);
  const route = useRef<SVGPathElement>(null);
  const ring = useRef<SVGCircleElement>(null);
  const plate = useRef<HTMLSpanElement>(null);
  const status = useRef<HTMLSpanElement>(null);
  const played = useRef(false);

  const play = useCallback(() => {
    const drawn = DRAW_DELAY + motion.draw;
    return [
      route.current &&
        animate(route.current, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], {
          duration: "draw",
          easing: "inOut",
          delay: DRAW_DELAY,
        }),
      ring.current &&
        animate(
          ring.current,
          [
            { r: 9, opacity: 0.7 },
            { r: 22, opacity: 0 },
          ],
          { duration: "enter", delay: DRAW_DELAY },
        ),
      plate.current &&
        animate(
          plate.current,
          [
            { opacity: 0, scale: 0.96 },
            { opacity: 1, scale: 1 },
          ],
          { duration: "enter", delay: drawn - 80 },
        ),
      status.current &&
        animate(
          status.current,
          [
            { opacity: 0, translate: "0 4px" },
            { opacity: 1, translate: "0 0" },
          ],
          { duration: "enter", delay: drawn + 40 },
        ),
    ];
  }, []);

  // Layout effect: the first frame of the first play applies before the first paint.
  useLayoutEffect(() => {
    const box = figure.current?.getBoundingClientRect();
    if (!box || box.top >= window.innerHeight || box.bottom <= 0 || prefersReducedMotion()) return;
    played.current = true;
    const running = play();
    return () => running.forEach((animation) => animation?.cancel());
  }, [play]);

  // Replays the moment on a timer for as long as the plan is actually on screen; starts
  // it right away if the figure scrolls into view later, since the layout effect above
  // only covers what is already visible at load.
  useEffect(() => {
    const node = figure.current;
    if (!node || prefersReducedMotion() || typeof IntersectionObserver === "undefined") return;
    let timer: ReturnType<typeof setInterval> | null = null;
    let running: (Animation | null)[] = [];
    const seen = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting && !timer) {
        if (!played.current) {
          played.current = true;
          running = play();
        }
        timer = setInterval(() => {
          running = play();
        }, LOOP_MS);
      } else if (!entry?.isIntersecting && timer) {
        clearInterval(timer);
        timer = null;
      }
    });
    seen.observe(node);
    return () => {
      seen.disconnect();
      if (timer) clearInterval(timer);
      running.forEach((animation) => animation?.cancel());
    };
  }, [play]);

  return { figure, route, ring, plate, status };
}

function HeroPlan() {
  const { t } = useLocale();
  const { figure, route, ring, plate, status } = useRouteMoment();
  return (
    <figure
      ref={figure}
      className="grid gap-16 stack:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] stack:items-start stack:gap-48"
    >
      <div className="flex items-center gap-16">
        <span ref={plate} className="inline-flex shrink-0">
          <RoomPlate number={TARGET} size="xl" />
        </span>
        <div className="grid min-w-0 justify-items-start gap-8">
          <p className="text-body font-semibold">{t("landing.hero.planWhere")}</p>
          <span ref={status} className="inline-flex max-w-full">
            <StatusChip status="free" until="11:40" />
          </span>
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
            ref={route}
            d={ROUTE_PATH}
            pathLength={1}
            strokeDasharray="1"
            fill="none"
            strokeWidth={5}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="stroke-signal"
          />
          <circle
            ref={ring}
            cx={start.x}
            cy={start.y}
            r={9}
            opacity={0}
            fill="none"
            strokeWidth={2}
            className="stroke-signal"
            aria-hidden="true"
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
