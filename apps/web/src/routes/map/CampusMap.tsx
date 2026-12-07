import type { BuildingOut, LessonOut, RoomOut, TermOut } from "@nova/api-client";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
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
import { FloorPlan } from "./FloorPlan";

function nowMinutes(): number {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
}

interface Loaded {
  buildings: BuildingOut[];
  rooms: RoomOut[];
  lessons: LessonOut[];
  term: TermOut | undefined;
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
  const [view, setView] = useState<{ building: string; floor: number } | null>(null);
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
        const lessons = term ? await structureApi.listLessons({ term_id: term.id }) : [];
        if (cancelled) return;
        setFailed(false);
        setData({ buildings, rooms, lessons, term });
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
  const buildingId = view?.building ?? selected?.building_id ?? data?.buildings[0]?.id ?? null;
  const floor = view?.floor ?? (selected ? floorOf(selected.name) : 1);

  const todays = useMemo(
    () => (data?.term ? lessonsOn(data.lessons, data.term, today) : []),
    [data, today],
  );
  const statusOf = useMemo(() => (roomId: string) => roomNow(roomId, todays, now), [todays, now]);

  const buildingRooms = (data?.rooms ?? []).filter((room) => room.building_id === buildingId);
  const floors = [...new Set(buildingRooms.map((room) => floorOf(room.name)))].sort(
    (a, b) => a - b,
  );
  const floorRooms = buildingRooms
    .filter((room) => floorOf(room.name) === floor)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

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
                          {t("room.floor", { floor: floorOf(room.name) })}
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
                    onClick={() => setView({ building: b.id, floor: 1 })}
                  >
                    {b.name}
                  </ToggleButton>
                ))}
              </div>
            ) : null}
            {floors.length > 1 ? (
              <div role="group" aria-label={t("map.floor")} className="flex gap-4">
                {floors.map((f) => (
                  <ToggleButton
                    key={f}
                    label={`${t("map.floor")} ${f}`}
                    pressed={f === floor}
                    onClick={() => setView({ building: buildingId ?? "", floor: f })}
                  >
                    {f}
                  </ToggleButton>
                ))}
              </div>
            ) : null}
          </div>
          <Panel padded>
            <div className="overflow-x-auto">
              <div className="min-w-[36rem]">
                <FloorPlan
                  title={planTitle}
                  rooms={floorRooms}
                  statusOf={statusOf}
                  selectedId={selected?.id ?? null}
                  onSelect={select}
                />
              </div>
            </div>
          </Panel>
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

function RoomCard({ room, building, now }: { room: RoomOut; building: string; now: RoomNow }) {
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
              {building}, {t("room.floor", { floor: floorOf(room.name) })}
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
