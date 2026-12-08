import type {
  BuildingOut,
  FloorPlanOut,
  LessonOut,
  PlanShape,
  RoomOut,
  TermOut,
} from "@nova/api-client";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { structureApi } from "../../lib/authStore";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { floorOf, lessonsOn, roomNow, type RoomNow } from "../../lib/roomStatus";
import { todayIso } from "../../lib/weeks";
import { PageHeader } from "../../ui/PageHeader";
import { Panel } from "../../ui/Panel";
import { RoomPlate } from "../../ui/RoomPlate";
import { EmptyState, ErrorState, LoadingState } from "../../ui/States";
import { StatusChip } from "../../ui/StatusChip";
import { TextField } from "../../ui/TextField";
import { buildCampus } from "./campus";
import { FloorSwitcher } from "./FloorSwitcher";
import { MapCanvas } from "./MapCanvas";
import type { PlaceInfo } from "./PlanShapes";

function nowMinutes(): number {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
}

interface Loaded {
  buildings: BuildingOut[];
  rooms: RoomOut[];
  lessons: LessonOut[];
  term: TermOut | undefined;
  plans: FloorPlanOut[];
}

/**
 * Campus map (DEMO-U4): pick a building and a floor, find a room by its number, see on
 * the plan where it is and whether it's free by the timetable. `?room=<id>` (the link
 * from a class in the schedule) opens the right building and floor with the room lit.
 */
export function CampusMap() {
  const { t } = useLocale();
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const roomFromUrl = typeof search.room === "string" ? search.room : null;

  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [view, setView] = useState<{ building: string; floor: number; direction: number } | null>(
    null,
  );
  const [query, setQuery] = useState("");
  const [now, setNow] = useState(nowMinutes);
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
        const [lessons, plans] = await Promise.all([
          term ? structureApi.listLessons({ term_id: term.id }) : Promise.resolve([]),
          Promise.all(buildings.map((b) => structureApi.listFloorPlans(b.id))).then((lists) =>
            lists.flat(),
          ),
        ]);
        if (cancelled) return;
        setFailed(false);
        setData({ buildings, rooms, lessons, term, plans });
      } catch {
        if (!cancelled) setFailed(true);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [today, reloadTick]);

  const selected = data?.rooms.find((room) => room.id === roomFromUrl) ?? null;

  // The room in the URL decides the building and floor until the person picks another;
  // without one, start at the first building's first floor.
  const campus = useMemo(() => (data ? buildCampus(data.rooms, data.plans) : null), [data]);
  const spot = selected && campus ? campus.whereIs(selected.id) : null;
  const buildingId = view?.building ?? spot?.buildingId ?? data?.buildings[0]?.id ?? null;
  const floors = campus && buildingId ? campus.floorsOf(buildingId) : [];
  const floor = view?.floor ?? spot?.floor ?? floors[0] ?? 1;
  const roomNames = useMemo(
    () => new Map((data?.rooms ?? []).map((room) => [room.id, room.name])),
    [data],
  );

  const todays = useMemo(
    () => (data?.term ? lessonsOn(data.lessons, data.term, today) : []),
    [data, today],
  );
  const statusOf = useMemo(() => (roomId: string) => roomNow(roomId, todays, now), [todays, now]);

  const place = useCallback(
    (shape: PlanShape): PlaceInfo => ({
      number: shape.room_id ? (roomNames.get(shape.room_id) ?? null) : null,
      now: shape.room_id ? statusOf(shape.room_id) : null,
    }),
    [roomNames, statusOf],
  );

  const needle = query.trim().toLowerCase();
  const results = needle
    ? (data?.rooms ?? []).filter((room) => room.name.toLowerCase().includes(needle)).slice(0, 8)
    : [];

  function select(roomId: string) {
    setView(null);
    void navigate({ to: "/map", search: { room: roomId }, replace: true });
  }

  const buildingName = (id: string) => data?.buildings.find((b) => b.id === id)?.name ?? "";

  if (failed) {
    return (
      <>
        <PageHeader title={t("map.title")} />
        <ErrorState onRetry={() => setReloadTick((n) => n + 1)} />
      </>
    );
  }
  if (!data) {
    return (
      <>
        <PageHeader title={t("map.title")} />
        <LoadingState />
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

  const plan = campus?.planOf(buildingId ?? "", floor) ?? {
    width: 1,
    height: 1,
    shapes: [],
    auto: false,
  };
  const planTitle = t("map.planTitle", {
    building: buildingName(buildingId ?? ""),
    floor: floor ?? 1,
  });

  return (
    <>
      <PageHeader title={buildingName(buildingId ?? "")} lede={t("map.lede")} />
      <div className="grid items-start gap-16 stack:grid-cols-[18rem_minmax(0,1fr)]">
        <div className="grid gap-12">
          <TextField
            label={t("map.searchLabel")}
            hint={t("map.searchHint")}
            type="search"
            inputMode="text"
            autoComplete="off"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {needle ? (
            results.length > 0 ? (
              <ul aria-label={t("map.results")} className="grid gap-4">
                {results.map((room) => (
                  <li key={room.id}>
                    <button
                      type="button"
                      onClick={() => {
                        select(room.id);
                        setQuery("");
                      }}
                      className="flex w-full items-center gap-12 rounded-md bg-surface p-8 text-left inset-ring inset-ring-line hover:bg-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal"
                    >
                      <RoomPlate number={room.name} className="shrink-0" />
                      <span className="grid gap-2">
                        <span className="text-small text-sub">
                          {buildingName(room.building_id)},{" "}
                          {t("room.floor", {
                            floor: campus?.whereIs(room.id)?.floor ?? floorOf(room.name),
                          })}
                        </span>
                        <StatusChip
                          status={statusOf(room.id).status}
                          {...(statusOf(room.id).until
                            ? { until: statusOf(room.id).until ?? "" }
                            : {})}
                        />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p role="status" className="text-small text-sub">
                {t("map.noResults")}
              </p>
            )
          ) : null}
          {selected ? (
            <RoomCard
              room={selected}
              building={buildingName(selected.building_id)}
              floor={spot?.floor ?? floorOf(selected.name)}
              now={statusOf(selected.id)}
            />
          ) : (
            <p className="text-small text-sub">{t("map.pickHint")}</p>
          )}
        </div>

        <div className="grid gap-12">
          <div className="flex flex-wrap items-center gap-8">
            {data.buildings.length > 1 ? (
              <div role="group" aria-label={t("map.building")} className="flex flex-wrap gap-4">
                {data.buildings.map((b) => (
                  <ToggleButton
                    key={b.id}
                    pressed={b.id === buildingId}
                    onClick={() =>
                      setView({
                        building: b.id,
                        floor: campus?.floorsOf(b.id)[0] ?? 1,
                        direction: 0,
                      })
                    }
                  >
                    {b.name}
                  </ToggleButton>
                ))}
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
          <MapCanvas
            title={planTitle}
            plan={plan}
            floorKey={`${buildingId ?? ""}:${floor}`}
            direction={view?.direction ?? 0}
            place={place}
            selectedRoomId={selected?.id ?? null}
            focusRoomId={selected?.id ?? plan.shapes.find((s) => s.room_id)?.room_id ?? null}
            onSelect={select}
            className="h-[min(68vh,40rem)] min-h-[22rem]"
          />
          {plan.auto ? <p className="text-small text-sub">{t("map.autoPlan")}</p> : null}
          <p className="text-small text-sub">{t("map.legend")}</p>
        </div>
      </div>
    </>
  );
}

function ToggleButton({
  label,
  pressed,
  onClick,
  children,
}: {
  label?: string;
  pressed: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={label}
      onClick={onClick}
      className={cx(
        "min-h-control touch:min-h-tap min-w-control rounded-md px-12 text-body font-semibold tabular-nums transition-colors",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal",
        pressed
          ? "bg-signal text-on-signal"
          : "bg-surface text-ink inset-ring inset-ring-line-strong hover:bg-paper",
      )}
    >
      {children}
    </button>
  );
}

function RoomCard({
  room,
  building,
  floor,
  now,
}: {
  room: RoomOut;
  building: string;
  floor: number;
  now: RoomNow;
}) {
  const { t } = useLocale();
  return (
    <Panel padded>
      <div className="grid gap-12">
        <div className="flex items-start gap-12">
          <RoomPlate
            number={room.name}
            size="lg"
            current={now.status !== "free"}
            className="shrink-0"
          />
          <div className="grid gap-4">
            <p className="text-small text-sub">
              {building}, {t("room.floor", { floor })}
            </p>
            <StatusChip status={now.status} {...(now.until ? { until: now.until } : {})} />
          </div>
        </div>
        {now.current ? (
          <p className="text-small text-ink">
            {t("map.nowClass", {
              subject: now.current.subject.name,
              group: now.current.group.code,
            })}
          </p>
        ) : null}
        <p className="text-small text-sub">
          {now.next
            ? t("map.nextClass", {
                time: now.next.starts_at,
                subject: now.next.subject.name,
                group: now.next.group.code,
              })
            : t("map.noMoreToday")}
        </p>
      </div>
    </Panel>
  );
}
