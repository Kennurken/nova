import type { FreeRoomOut, PairSlotOut } from "@nova/api-client";
import { useEffect, useId, useState, type FormEvent } from "react";
import { bookingsApi } from "../../lib/authStore";
import { campusNow, minutesOfDay } from "../../lib/campusTime";
import { useLocale } from "../../lib/i18n";
import { addDaysIso } from "../../lib/weeks";
import { Button } from "../../ui/Button";
import { RoomPlate } from "../../ui/RoomPlate";
import { Select } from "../../ui/Select";
import { TextField } from "../../ui/TextField";

/** Days a booking may be made ahead (`HORIZON_DAYS` of the API). */
const HORIZON_DAYS = 30;
/** The tightest fits shown first; the rest wait behind a button, not under the map. */
const FIRST = 6;
/** The most `GET /bookings/free` accepts (`seats`, `le=2000`). */
const SEATS_MAX = 2000;

export interface RoomFinderProps {
  /** Where a room is, as the map writes it: building and floor. */
  whereOf: (roomId: string) => string;
  /** The person chose a room: open it on the map with this day and pair ready to book. */
  onPick: (roomId: string, initial: { date: string; slot: number }) => void;
}

type Found = { date: string; slot: number; seats: number; rooms: FreeRoomOut[] } | "failed" | null;

/**
 * DF10: how many people, which day, which pair, and the campus answers with free rooms
 * that hold them, the tightest fit first. Rooms with no seat count are never offered.
 */
export function RoomFinder({ whereOf, onPick }: RoomFinderProps) {
  const { t } = useLocale();
  const headingId = useId();
  const today = campusNow().date;
  const [slots, setSlots] = useState<PairSlotOut[] | "failed" | null>(null);
  const [seats, setSeats] = useState("");
  const [date, setDate] = useState(today);
  const [slot, setSlot] = useState<number | null>(null);
  const [seatsError, setSeatsError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<Found>(null);
  const [reload, setReload] = useState(0);
  const [all, setAll] = useState(false);

  useEffect(() => {
    let cancelled = false;
    bookingsApi
      .slots()
      .then((out) => {
        if (!cancelled) setSlots(out);
      })
      .catch(() => {
        if (!cancelled) setSlots("failed");
      });
    return () => {
      cancelled = true;
    };
  }, [reload]);

  const nowMinute = campusNow().minute;
  const isOver = (s: PairSlotOut) => date === today && minutesOfDay(s.ends_at) <= nowMinute;
  const grid = Array.isArray(slots) ? slots : [];
  // The pair asked for, or else the first one still ahead on that day.
  const chosen =
    grid.find((s) => s.number === slot && !isOver(s)) ?? grid.find((s) => !isOver(s)) ?? null;

  async function find(event: FormEvent) {
    event.preventDefault();
    const count = Number(seats);
    if (!Number.isInteger(count) || count < 1 || count > SEATS_MAX) {
      setSeatsError(true);
      return;
    }
    if (!chosen) return;
    setSeatsError(false);
    setBusy(true);
    try {
      const rooms = await bookingsApi.free({ date, slot: chosen.number, seats: count });
      setFound({ date, slot: chosen.number, seats: count, rooms });
      setAll(false);
    } catch {
      setFound("failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-labelledby={headingId}
      className="grid gap-12 rounded-lg bg-surface p-12 inset-ring inset-ring-line phone:p-16"
    >
      <div className="grid gap-2">
        <h2 id={headingId} className="text-body font-semibold text-ink">
          {t("booking.find.title")}
        </h2>
        <p className="text-small text-pretty text-sub">{t("booking.find.lede")}</p>
      </div>

      {slots === "failed" ? (
        <div className="grid justify-items-start gap-8">
          <p role="alert" className="text-small text-sub">
            {t("booking.find.failed")}
          </p>
          <Button
            variant="secondary"
            onClick={() => {
              setSlots(null);
              setReload((n) => n + 1);
            }}
          >
            {t("action.retry")}
          </Button>
        </div>
      ) : slots !== null && slots.length === 0 ? (
        <p className="text-small text-sub">{t("booking.find.noGrid")}</p>
      ) : (
        <form
          noValidate
          onSubmit={(event) => void find(event)}
          className="grid gap-12 stack:grid-cols-[minmax(0,9rem)_minmax(0,11rem)_minmax(0,1fr)_auto] stack:items-start"
        >
          <TextField
            label={t("booking.find.seats")}
            type="number"
            inputMode="numeric"
            min={1}
            max={SEATS_MAX}
            // Checked on submit with its own message; a "required" note would wrap the
            // short label and knock the row out of line.
            aria-required
            value={seats}
            error={seatsError ? t("booking.find.seatsInvalid") : undefined}
            onChange={(event) => {
              setSeats(event.target.value);
              setSeatsError(false);
            }}
            inputClassName="tabular-nums"
          />
          <TextField
            label={t("booking.dayLabel")}
            type="date"
            min={today}
            max={addDaysIso(today, HORIZON_DAYS)}
            value={date}
            onChange={(event) => {
              const next = event.target.value;
              if (next >= today && next <= addDaysIso(today, HORIZON_DAYS)) setDate(next);
            }}
            inputClassName="tabular-nums"
          />
          <Select
            label={t("booking.find.slot")}
            placeholder={false}
            disabled={slots === null}
            value={chosen ? String(chosen.number) : ""}
            onChange={(event) => setSlot(Number(event.target.value))}
            options={grid.map((s) => ({
              value: String(s.number),
              label: t("booking.find.slotOption", {
                number: s.number,
                time: `${s.starts_at}–${s.ends_at}`,
              }),
              disabled: isOver(s),
            }))}
          />
          {/* Lines up with the inputs, not with their labels. */}
          <Button
            type="submit"
            loading={busy}
            disabled={slots === null || !chosen}
            className="stack:mt-[calc(1lh+0.25rem)]"
          >
            {t("booking.find.submit")}
          </Button>
        </form>
      )}

      {found === "failed" ? (
        <p role="alert" className="text-small text-busy">
          {t("booking.find.failed")}
        </p>
      ) : found ? (
        <div role="status" className="grid gap-8">
          {found.rooms.length === 0 ? (
            <p className="text-small text-pretty text-sub">
              {t("booking.find.none", { seats: found.seats })}
            </p>
          ) : (
            <>
              <h3 className="text-small font-semibold text-sub">{t("booking.find.results")}</h3>
              <ul className="grid gap-6 phone:grid-cols-2 stack:grid-cols-3">
                {(all ? found.rooms : found.rooms.slice(0, FIRST)).map((room) => {
                  return (
                    <li key={room.room_id}>
                      <button
                        type="button"
                        aria-label={t("booking.find.show", {
                          room: room.name,
                          count: room.capacity,
                        })}
                        onClick={() => onPick(room.room_id, { date: found.date, slot: found.slot })}
                        className="flex w-full items-center gap-12 rounded-md bg-paper p-8 text-left transition-[background-color,scale] duration-state hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal active:scale-[0.99]"
                      >
                        <RoomPlate number={room.name} className="shrink-0" />
                        <span className="grid min-w-0 gap-2">
                          <span className="text-small font-semibold text-ink tabular-nums">
                            {t("booking.find.capacity", { count: room.capacity })}
                          </span>
                          <span className="text-small break-words text-sub">
                            {whereOf(room.room_id)}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {!all && found.rooms.length > FIRST ? (
                <Button
                  variant="quiet"
                  className="-ml-10 justify-self-start px-10"
                  onClick={() => setAll(true)}
                >
                  {t("booking.find.more", { count: found.rooms.length - FIRST })}
                </Button>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </section>
  );
}
