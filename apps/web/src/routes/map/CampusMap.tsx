import type {
  BuildingOut,
  DayOut,
  FloorPlanOut,
  PlanShape,
  RoomOut,
  TermOut,
} from "@nova/api-client";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { bookingsApi, structureApi } from "../../lib/authStore";
import { useAuth } from "../../lib/useAuth";
import { Button, buttonClass } from "../../ui/Button";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { nextInDirection } from "../../lib/plan/geometry";
import { floorOf, lessonsOn, roomClasses, roomNow, type RoomClass } from "../../lib/roomStatus";
import { isoWeekday, todayIso } from "../../lib/weeks";
import { PageHeader } from "../../ui/PageHeader";
import { RoomPlate } from "../../ui/RoomPlate";
import { PlanSkeleton } from "../../ui/PageSkeletons";
import { EmptyState, ErrorState } from "../../ui/States";
import { ChevronDownIcon, MapPinIcon } from "../../ui/icons";
import { StatusChip } from "../../ui/StatusChip";
import { TextField } from "../../ui/TextField";
import { buildCampus } from "./campus";
import { DayScrubber } from "./DayScrubber";
import { FloorSummary } from "./FloorSummary";
import { FloorSwitcher } from "./FloorSwitcher";
import { MapCanvas, type MapCanvasHandle } from "./MapCanvas";
import type { PlaceInfo } from "./PlanShapes";
import { roomUses, type RoomUse } from "./roomUse";
import { RoomBooking } from "./RoomBooking";
import { RoomFinder } from "./RoomFinder";
import { CloseButton, RoomDetails, RoomSheet } from "./RoomPanel";

function nowMinutes(): number {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
}

/**
 * Today's active bookings (DF2 tail) as classes, so the very same `roomNow()` that lights a
 * plate up for a lesson also lights it up for a booked pair — no second status mechanism.
 */
function bookingClasses(day: DayOut): RoomClass[] {
  const weekday = isoWeekday(day.date);
  const classes: RoomClass[] = [];
  for (const room of day.rooms) {
    for (const cell of room.cells) {
      if (cell.state !== "booking") continue;
      const slot = day.slots.find((s) => s.number === cell.slot);
      if (!slot) continue;
      classes.push({
        weekday,
        starts_at: slot.starts_at,
        ends_at: slot.ends_at,
        week_parity: "all",
        room: { id: room.room_id },
        lesson_type: "lecture",
        lessons: [],
      });
    }
  }
  return classes;
}

interface Loaded {
  buildings: BuildingOut[];
  rooms: RoomOut[];
  classes: RoomClass[];
  uses: ReadonlyMap<string, RoomUse>;
  term: TermOut | undefined;
  plans: FloorPlanOut[];
}

/** How much of the plan panel the phone's sheet hides, in panel pixels. */
function coveredBySheet(area: HTMLElement | null, sheetHeight: number): number {
  const panel = area?.firstElementChild?.getBoundingClientRect();
  if (!panel || sheetHeight === 0) return 0;
  const visibleBottom = Math.min(panel.bottom, window.innerHeight - sheetHeight);
  return Math.max(0, Math.min(panel.height, panel.bottom - visibleBottom));
}

const ARROWS = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
} as const;

/**
 * Campus map (DEMO-U4, FE8): pick a building and a floor, find a room by its number or on
 * the plan, see whether it is free by the timetable and what runs there today.
 * `?room=<id>` (the link from a class in the schedule) opens the right building and
 * floor, glides the plan to the room and lights its plate.
 */
export function CampusMap() {
  const { t, locale } = useLocale();
  const { me } = useAuth();
  const canEdit = me?.kind === "user" && me.role === "university_admin";
  const canBook =
    me?.kind === "user" &&
    (me.role === "teacher" || me.role === "curator" || me.role === "university_admin");
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const roomFromUrl = typeof search.room === "string" ? search.room : null;
  const headingId = useId();
  const resultsId = useId();
  const finderId = useId();
  const canvas = useRef<MapCanvasHandle>(null);
  const planArea = useRef<HTMLDivElement>(null);

  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [view, setView] = useState<{ building: string; floor: number; direction: number } | null>(
    null,
  );
  const [query, setQuery] = useState("");
  const [now, setNow] = useState(nowMinutes);
  /** Time of day the plan shows, minutes; `null` follows the clock. */
  const [pickedTime, setPickedTime] = useState<number | null>(null);
  const [focusRoom, setFocusRoom] = useState<string | null>(null);
  const [sheetHeight, setSheetHeight] = useState(0);
  /** DF10: the room finder is open, and the room it handed over with a day and pair. */
  const [finding, setFinding] = useState(false);
  const [handed, setHanded] = useState<{ roomId: string; date: string; slot: number } | null>(null);
  const today = todayIso();

  useEffect(() => {
    const id = setInterval(() => setNow(nowMinutes()), 60_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [buildings, rooms, terms] = await Promise.all([
          structureApi.listBuildings(),
          structureApi.listRooms(),
          structureApi.listTerms({ on: today }),
        ]);
        const term = terms.find((candidate) => candidate.week !== null) ?? terms[0];
        const [lessons, slots, plans] = await Promise.all([
          term ? structureApi.listLessons({ term_id: term.id }) : [],
          term ? structureApi.listRoomOccupancy({ term_id: term.id }) : [],
          // A building with no drawn plan yet (B6 isn't built on every server): the auto
          // layout from room numbers already covers that case, so a failed fetch here
          // reads the same as an empty list, not a reason to fail the whole page.
          Promise.all(
            buildings.map((b) =>
              structureApi.listFloorPlans(b.id).catch(() => [] as FloorPlanOut[]),
            ),
          ).then((lists) => lists.flat()),
        ]);
        if (cancelled) return;
        setFailed(false);
        setData({
          buildings,
          rooms,
          term,
          plans,
          classes: roomClasses(slots, lessons),
          uses: roomUses(slots),
        });
      } catch {
        if (!cancelled) setFailed(true);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [today, reloadTick, locale]);

  const selected = data?.rooms.find((room) => room.id === roomFromUrl) ?? null;
  const campus = useMemo(() => (data ? buildCampus(data.rooms, data.plans) : null), [data]);
  const spot = selected && campus ? campus.whereIs(selected.id) : null;

  // The room in the URL decides the building and floor until the person picks another.
  const buildingId = view?.building ?? spot?.buildingId ?? data?.buildings[0]?.id ?? null;
  const floors = campus && buildingId ? campus.floorsOf(buildingId) : [];
  const floor = view?.floor ?? spot?.floor ?? floors[0] ?? 1;
  const floorKey = `${buildingId ?? ""}:${floor}`;

  const todays = useMemo(
    () => (data?.term ? lessonsOn(data.classes, data.term, today) : []),
    [data, today],
  );

  // Today's bookings of the visible building only (DF2 tail): a room elsewhere doesn't
  // need its grid fetched just to paint a plate that is off-screen. Tagged with the
  // building it was fetched for, so switching buildings never paints with stale data
  // while the new one is still loading.
  const [bookingsLoaded, setBookingsLoaded] = useState<{
    buildingId: string;
    classes: RoomClass[];
  } | null>(null);
  useEffect(() => {
    if (!buildingId) return;
    let cancelled = false;
    bookingsApi
      .day(today, buildingId)
      .then((out) => {
        if (!cancelled) setBookingsLoaded({ buildingId, classes: bookingClasses(out) });
      })
      .catch(() => {
        if (!cancelled) setBookingsLoaded({ buildingId, classes: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [buildingId, today, reloadTick]);
  const bookings = bookingsLoaded?.buildingId === buildingId ? bookingsLoaded.classes : [];

  // A lesson or a booking, whichever is on: they never share a pair (booking a room a
  // lesson already holds is refused), so the plate's single status reads either the same.
  const occupied = useMemo(() => [...todays, ...bookings], [todays, bookings]);
  const minute = pickedTime ?? now;
  const statusOf = useCallback(
    (roomId: string) => roomNow(roomId, occupied, minute),
    [occupied, minute],
  );
  const roomNames = useMemo(
    () => new Map((data?.rooms ?? []).map((room) => [room.id, room.name])),
    [data],
  );
  const uses = data?.uses;
  const roomBuilding = useMemo(
    () => new Map((data?.rooms ?? []).map((room) => [room.id, room.building_id])),
    [data],
  );
  const place = useCallback(
    (shape: PlanShape): PlaceInfo => ({
      number: shape.room_id ? (roomNames.get(shape.room_id) ?? null) : null,
      now: shape.room_id ? statusOf(shape.room_id) : null,
      use: shape.room_id ? (uses?.get(shape.room_id) ?? null) : null,
    }),
    [roomNames, statusOf, uses],
  );

  const plan = campus?.planOf(buildingId ?? "", floor) ?? {
    width: 1,
    height: 1,
    shapes: [],
    auto: false,
  };
  const places = plan.shapes.filter((s) => s.room_id !== null);
  const selectedHere = selected && places.some((s) => s.room_id === selected.id) ? selected : null;

  const covered = () => coveredBySheet(planArea.current, sheetHeight);

  // A room picked elsewhere (the schedule's link, the search) glides into view. One
  // pressed on the plan stays under the finger; the plan moves only if the sheet hides it.
  const centered = useRef<string | null>(null);
  const pickedOnPlan = useRef<string | null>(null);
  useEffect(() => {
    const id = selectedHere?.id ?? null;
    if (!id) {
      canvas.current?.setBottomInset(0);
      return;
    }
    const key = `${id}@${floorKey}`;
    canvas.current?.setBottomInset(covered());
    if (centered.current === key || pickedOnPlan.current === id) {
      canvas.current?.revealRoom(id);
    } else {
      canvas.current?.centerOnRoom(id, true);
    }
    centered.current = key;
    pickedOnPlan.current = null;
    // Only when the room, the floor or the sheet changes: a minute tick must not pull the
    // plan back after the person moved it away.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedHere?.id, floorKey, sheetHeight]);

  const needle = query.trim().toLowerCase();
  const results = needle
    ? (data?.rooms ?? []).filter((room) => room.name.toLowerCase().includes(needle)).slice(0, 8)
    : [];

  function select(roomId: string, onPlan = false) {
    if (onPlan) pickedOnPlan.current = roomId;
    setView(null);
    setFocusRoom(roomId);
    void navigate({ to: "/map", search: { room: roomId }, replace: true });
  }
  function deselect() {
    centered.current = null;
    // The finder's day and pair belonged to that one visit to the room.
    setHanded(null);
    void navigate({ to: "/map", search: {}, replace: true });
  }

  function onPlaceKeyDown(event: KeyboardEvent<SVGGElement>, roomId: string) {
    const direction = ARROWS[event.key as keyof typeof ARROWS];
    if (!direction) return;
    event.preventDefault();
    event.stopPropagation();
    const from = places.find((s) => s.room_id === roomId);
    const to = from ? nextInDirection(from, places, direction) : null;
    if (!to?.room_id) return;
    setFocusRoom(to.room_id);
    planArea.current
      ?.querySelector<SVGGElement>(`[data-room="${to.room_id}"]`)
      ?.focus({ preventScroll: true });
    canvas.current?.revealRoom(to.room_id);
  }

  const buildingName = (id: string) => data?.buildings.find((b) => b.id === id)?.name ?? "";
  const buildingMapsUrl = (id: string | null) =>
    data?.buildings.find((b) => b.id === id)?.maps_url ?? null;

  if (failed) {
    return (
      <>
        <PageHeader title={t("map.title")} />
        <ErrorState
          onRetry={() => {
            // Back to the skeleton at once: the press is answered, not left hanging.
            setFailed(false);
            setReloadTick((n) => n + 1);
          }}
        />
      </>
    );
  }
  if (!data) {
    return (
      <>
        <PageHeader title={t("map.title")} />
        <PlanSkeleton />
      </>
    );
  }
  if (data.rooms.length === 0) {
    return (
      <>
        <PageHeader title={t("map.title")} />
        <EmptyState title={t("map.emptyTitle")} text={t("map.emptyText")} />
      </>
    );
  }

  // Two or three short names read best as a segment; long or many ones go into a list.
  const segmented =
    data.buildings.length <= 3 && data.buildings.every((b) => [...b.name].length <= 24);
  const planTitle = t("map.planTitle", { building: buildingName(buildingId ?? ""), floor });
  const focusRoomId =
    focusRoom && places.some((s) => s.room_id === focusRoom)
      ? focusRoom
      : (selectedHere?.id ?? places[0]?.room_id ?? null);
  const whereOf = (room: RoomOut) =>
    t("map.where", {
      building: buildingName(room.building_id),
      floor: campus?.whereIs(room.id)?.floor ?? floorOf(room.name),
    });

  return (
    <>
      <PageHeader
        title={buildingName(buildingId ?? "")}
        lede={<span className="hidden stack:inline">{t("map.lede")}</span>}
        actions={
          <>
            {buildingMapsUrl(buildingId) ? (
              <a
                href={buildingMapsUrl(buildingId) ?? ""}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-4 rounded-md px-8 text-small font-medium text-signal transition-colors duration-state hover:text-signal-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal"
              >
                <MapPinIcon />
                {t("map.exactAddress")}
              </a>
            ) : null}
            {canEdit ? (
              <Link to="/map/edit" className={buttonClass("secondary", "hidden lg:inline-flex")}>
                {t("editor.open")}
              </Link>
            ) : undefined}
          </>
        }
      />
      <div className="mb-12 grid gap-12 stack:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] stack:items-end">
        <div className="relative">
          <TextField
            label={t("map.searchLabel")}
            hint={t("map.searchHint")}
            type="search"
            inputMode="text"
            autoComplete="off"
            value={query}
            aria-controls={needle ? resultsId : undefined}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setQuery("");
            }}
          />
          {needle ? (
            <div
              id={resultsId}
              className="nova-glass absolute inset-x-0 top-[calc(100%-1.25rem)] z-20 mt-4 max-h-[22rem] overflow-y-auto rounded-lg p-6 inset-ring inset-ring-line"
            >
              {results.length > 0 ? (
                <ul aria-label={t("map.results")} className="grid gap-4">
                  {results.map((room) => {
                    const status = statusOf(room.id);
                    return (
                      <li key={room.id}>
                        <button
                          type="button"
                          onClick={() => {
                            select(room.id);
                            setQuery("");
                          }}
                          className="flex w-full items-center gap-12 rounded-md p-8 text-left transition-colors duration-state hover:bg-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal active:scale-[0.99]"
                        >
                          <RoomPlate number={room.name} className="shrink-0" />
                          <span className="grid min-w-0 gap-2">
                            <span className="text-small break-words text-sub">{whereOf(room)}</span>
                            <StatusChip
                              status={status.status}
                              {...(status.until ? { until: status.until } : {})}
                            />
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p role="status" className="p-8 text-small text-sub">
                  {t("map.noResults")}
                </p>
              )}
            </div>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-8 stack:justify-end">
          {canBook ? (
            <Button
              variant="secondary"
              aria-expanded={finding}
              aria-controls={finding ? finderId : undefined}
              onClick={() => setFinding((open) => !open)}
            >
              {t("booking.find.open")}
              <ChevronDownIcon
                aria-hidden="true"
                className={cx(
                  "size-16 transition-transform duration-state motion-reduce:transition-none",
                  finding && "rotate-180",
                )}
              />
            </Button>
          ) : null}
          {data.buildings.length > 1 && !segmented ? (
            <label className="min-w-0">
              <span className="sr-only">{t("map.building")}</span>
              <select
                value={buildingId ?? ""}
                onChange={(event) =>
                  setView({
                    building: event.target.value,
                    floor: campus?.floorsOf(event.target.value)[0] ?? 1,
                    direction: 0,
                  })
                }
                className="h-control w-full max-w-[22rem] min-w-0 truncate rounded-md border border-field bg-surface px-10 text-body font-semibold text-ink touch:h-tap focus-visible:outline-2 focus-visible:outline-signal"
              >
                {data.buildings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {data.buildings.length > 1 && segmented ? (
            <div
              role="group"
              aria-label={t("map.building")}
              className="grid grid-cols-2 gap-4 rounded-lg bg-muted p-4 phone:flex phone:flex-wrap"
            >
              {data.buildings.map((b) => {
                const pressed = b.id === buildingId;
                return (
                  <button
                    key={b.id}
                    type="button"
                    aria-pressed={pressed}
                    onClick={() =>
                      setView({
                        building: b.id,
                        floor: campus?.floorsOf(b.id)[0] ?? 1,
                        direction: 0,
                      })
                    }
                    className={cx(
                      "min-h-control touch:min-h-tap rounded-md px-10 text-small font-semibold text-balance phone:px-12 phone:text-body transition-[background-color,color,box-shadow,transform] duration-state",
                      "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal active:scale-[0.97]",
                      pressed
                        ? "bg-surface text-ink shadow-[0_1px_3px_rgb(23_33_43/0.12)] inset-ring inset-ring-line"
                        : "text-sub hover:text-ink",
                    )}
                  >
                    {b.name}
                  </button>
                );
              })}
            </div>
          ) : null}
          {floors.length > 1 ? (
            <FloorSwitcher
              floors={floors}
              value={floor}
              onChange={(f) =>
                setView({ building: buildingId ?? "", floor: f, direction: Math.sign(f - floor) })
              }
            />
          ) : null}
        </div>
      </div>

      {canBook && finding ? (
        <div id={finderId} className="mb-16">
          <RoomFinder
            whereOf={(roomId) => {
              const room = data.rooms.find((r) => r.id === roomId);
              return room ? whereOf(room) : "";
            }}
            onPick={(roomId, initial) => {
              setHanded({ roomId, ...initial });
              select(roomId);
            }}
          />
        </div>
      ) : null}

      <div className="grid gap-16 stack:grid-cols-[minmax(0,1fr)_21rem]">
        <div ref={planArea} className="grid min-w-0 content-start gap-8">
          <MapCanvas
            ref={canvas}
            title={planTitle}
            plan={plan}
            floorKey={floorKey}
            direction={view?.direction ?? 0}
            place={place}
            selectedRoomId={selectedHere?.id ?? null}
            focusRoomId={focusRoomId}
            onSelect={(roomId) => select(roomId, true)}
            onPlaceKeyDown={onPlaceKeyDown}
            className="h-[max(22rem,calc(100dvh-17rem))] stack:h-[clamp(22rem,calc(100dvh-20rem),46rem)]"
          />
          <DayScrubber
            classes={todays.filter((c) => roomBuilding.get(c.room.id) === buildingId)}
            now={now}
            value={pickedTime}
            onChange={setPickedTime}
          />
          <p className="text-small text-sub">
            {plan.auto ? `${t("map.autoPlan")} ` : ""}
            {t("map.legend")}
          </p>
          <p className="sr-only">{t("map.keysHint")}</p>
        </div>
        <RoomSheet
          open={selected !== null}
          onClose={deselect}
          labelledBy={headingId}
          onHeight={setSheetHeight}
          empty={
            <FloorSummary
              floor={floor}
              rooms={data.rooms.filter((room) => places.some((s) => s.room_id === room.id))}
              statusOf={statusOf}
              onSelect={(roomId) => select(roomId)}
            />
          }
        >
          {(close) =>
            selected ? (
              <RoomDetails
                room={selected}
                where={whereOf(selected)}
                // The lesson timetable only: the booking grid right below already shows
                // the room's bookings in full, this status line is not touched by them.
                now={roomNow(selected.id, todays, minute)}
                classes={todays.filter((l) => l.room.id === selected.id)}
                minute={minute}
                headingId={headingId}
                close={<CloseButton label={t("map.close")} onClick={close} />}
                booking={
                  <RoomBooking
                    // A room the finder handed over opens anew on its day and pair.
                    key={
                      handed?.roomId === selected.id
                        ? `${selected.id}:${handed.date}:${handed.slot}`
                        : selected.id
                    }
                    {...(handed?.roomId === selected.id
                      ? { initial: { date: handed.date, slot: handed.slot } }
                      : {})}
                    roomId={selected.id}
                    roomName={selected.name}
                    buildingId={selected.building_id}
                    canBook={canBook}
                  />
                }
              />
            ) : null
          }
        </RoomSheet>
      </div>
    </>
  );
}
