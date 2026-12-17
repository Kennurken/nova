import { ApiError, type BookingCell, type PairSlotOut } from "@nova/api-client";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { bookingsApi } from "../../lib/authStore";
import { campusNow, minutesOfDay } from "../../lib/campusTime";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { addDaysIso, formatDayMonth, isoWeekday } from "../../lib/weeks";
import { Button } from "../../ui/Button";
import { StatusBusyIcon, StatusFreeIcon } from "../../ui/icons";
import { TextField } from "../../ui/TextField";
import { toast } from "../../ui/Toast";

/** Days a booking may be made ahead (`HORIZON_DAYS` of the API). */
const HORIZON_DAYS = 30;
/** Days offered as one-tap chips; further dates go through the date field. */
const QUICK_DAYS = 7;
const PURPOSE_MAX = 120;

const ERROR_CODES = [
  "slot_taken",
  "too_many_bookings",
  "date_past",
  "date_too_far",
  "booking_past",
] as const;
type ErrorCode = (typeof ERROR_CODES)[number];

function errorCode(error: unknown): ErrorCode | "generic" {
  const code = error instanceof ApiError ? error.code : undefined;
  return ERROR_CODES.find((known) => known === code) ?? "generic";
}

interface Day {
  slots: PairSlotOut[];
  cells: BookingCell[];
}

export interface RoomBookingProps {
  roomId: string;
  roomName: string;
  buildingId: string;
  /** Teachers, curators and the university admin book; everyone else only looks. */
  canBook: boolean;
  /** Open on this day with this pair's form ready, as the room finder picked it (DF10). */
  initial?: { date: string; slot: number };
}

/**
 * A room's pairs on one day (DF2): which are free, which hold a class, which are booked
 * and by whom. Staff who may book take a free pair in two taps; their own booking can be
 * cancelled until the pair ends. Students see that a pair is taken, never by whom.
 */
export function RoomBooking({ roomId, roomName, buildingId, canBook, initial }: RoomBookingProps) {
  const { t, locale } = useLocale();
  const headingId = useId();
  const today = campusNow().date;
  const [date, setDate] = useState(initial?.date ?? today);
  const [day, setDay] = useState<Day | null>(null);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [picking, setPicking] = useState<number | null>(canBook ? (initial?.slot ?? null) : null);
  const [purpose, setPurpose] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  /** A pair the person tapped focuses its field; one the finder opened is only scrolled to. */
  const [tapped, setTapped] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const scrolled = useRef(false);
  /** What went wrong, under the pair it happened to. */
  const [problem, setProblem] = useState<{ slot: number; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    bookingsApi
      .day(date, buildingId)
      .then((out) => {
        if (cancelled) return;
        const room = out.rooms.find((r) => r.room_id === roomId);
        setDay({ slots: out.slots, cells: room?.cells ?? [] });
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [date, roomId, buildingId, reload]);

  useEffect(() => {
    if (!day || scrolled.current || tapped) return;
    scrolled.current = true;
    formRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [day, tapped]);

  /** Another day: the half-filled form and its error belong to the old one. */
  function pickDate(next: string) {
    if (next === date) return;
    setDate(next);
    setDay(null);
    setFailed(false);
    setPicking(null);
    setProblem(null);
    setPurpose("");
  }

  const quickDays = Array.from({ length: QUICK_DAYS }, (_, i) => addDaysIso(today, i));
  const lastDay = addDaysIso(today, HORIZON_DAYS);
  const nowMinute = campusNow().minute;

  function dayLabel(iso: string, index: number): string {
    if (index === 0) return t("booking.today");
    if (index === 1) return t("booking.tomorrow");
    return `${t(`weekday.${isoWeekday(iso)}` as "weekday.1")} ${Number(iso.slice(8, 10))}`;
  }

  function isOver(slot: PairSlotOut): boolean {
    return date < today || (date === today && minutesOfDay(slot.ends_at) <= nowMinute);
  }

  async function book(event: FormEvent, slot: PairSlotOut) {
    event.preventDefault();
    setBusy(slot.number);
    setProblem(null);
    try {
      await bookingsApi.book({
        room_id: roomId,
        date,
        slot: slot.number,
        purpose: purpose.trim(),
      });
      toast(
        t("booking.done", {
          room: roomName,
          date: formatDayMonth(date, locale),
          time: `${slot.starts_at}–${slot.ends_at}`,
        }),
      );
      setPicking(null);
      setPurpose("");
    } catch (error) {
      setProblem({ slot: slot.number, text: t(`booking.error.${errorCode(error)}`) });
    } finally {
      setBusy(null);
      setReload((n) => n + 1);
    }
  }

  async function cancel(slot: PairSlotOut, bookingId: string) {
    setBusy(slot.number);
    setProblem(null);
    try {
      await bookingsApi.cancel(bookingId);
      toast(t("booking.cancelled"));
    } catch (error) {
      setProblem({ slot: slot.number, text: t(`booking.error.${errorCode(error)}`) });
    } finally {
      setBusy(null);
      setReload((n) => n + 1);
    }
  }

  return (
    <section aria-labelledby={headingId} className="grid gap-12">
      <div className="grid gap-2">
        <h3 id={headingId} className="text-small font-semibold text-sub">
          {t("booking.title")}
        </h3>
        {canBook ? <p className="text-small text-pretty text-sub">{t("booking.lede")}</p> : null}
      </div>

      <div className="grid gap-8">
        <div
          role="group"
          aria-label={t("booking.dayLabel")}
          className="-mx-2 flex gap-6 overflow-x-auto px-2 pb-2 [scrollbar-width:none]"
        >
          {quickDays.map((iso, index) => {
            const checked = iso === date;
            return (
              <button
                key={iso}
                type="button"
                aria-pressed={checked}
                onClick={() => pickDate(iso)}
                className={cx(
                  "min-h-control shrink-0 rounded-md px-10 text-small font-semibold whitespace-nowrap tabular-nums touch:min-h-tap",
                  "transition-[background-color,color,scale] duration-state active:scale-97 active:duration-press",
                  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal",
                  checked
                    ? "bg-ink text-paper"
                    : "bg-paper text-ink inset-ring inset-ring-line hover:bg-muted",
                )}
              >
                {dayLabel(iso, index)}
              </button>
            );
          })}
        </div>
        <label className="flex items-center gap-8 text-small text-sub">
          <span>{t("booking.otherDay")}</span>
          <input
            type="date"
            value={date}
            min={today}
            max={lastDay}
            onChange={(event) => {
              const next = event.target.value;
              if (next >= today && next <= lastDay) pickDate(next);
            }}
            className="min-h-control rounded-md bg-surface px-8 text-small text-ink tabular-nums inset-ring inset-ring-line-strong focus-visible:outline-2 focus-visible:outline-signal touch:min-h-tap"
          />
        </label>
      </div>

      {failed ? (
        <div className="grid justify-items-start gap-8">
          <p role="alert" className="text-small text-sub">
            {t("booking.loadFailed")}
          </p>
          <Button
            variant="secondary"
            onClick={() => {
              setFailed(false);
              setReload((n) => n + 1);
            }}
          >
            {t("action.retry")}
          </Button>
        </div>
      ) : day === null ? (
        <ol aria-busy="true" className="grid gap-4">
          {Array.from({ length: 4 }, (_, i) => (
            <li key={i} className="h-[3.25rem] animate-pulse rounded-md bg-paper" />
          ))}
        </ol>
      ) : day.slots.length === 0 ? (
        <p className="text-small text-sub">{t("booking.noGrid")}</p>
      ) : (
        <ol className="grid gap-4" aria-busy={busy !== null || undefined}>
          {day.slots.map((slot) => {
            const cell = day.cells.find((c) => c.slot === slot.number);
            const state = cell?.state ?? "free";
            const booking = cell?.booking ?? null;
            const over = isOver(slot);
            const mine = state === "booking" && booking?.mine === true;
            const time = `${slot.starts_at}–${slot.ends_at}`;
            const open = picking === slot.number;
            return (
              <li
                key={slot.number}
                className={cx(
                  "grid gap-8 rounded-md px-10 py-8",
                  // A pair that is over recedes: no fill and a grey start time.
                  // Not opacity, which would push the grey text under 4.5:1.
                  mine
                    ? "bg-signal-tint inset-ring-2 inset-ring-signal"
                    : over
                      ? "inset-ring inset-ring-line"
                      : "bg-paper",
                )}
              >
                <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-12 gap-y-2">
                  <span className="grid min-w-[3.25rem] gap-2 whitespace-nowrap tabular-nums">
                    <span className={cx("text-body font-bold", over ? "text-sub" : "text-ink")}>
                      {slot.starts_at}
                    </span>
                    <span className="text-small text-sub">
                      {t("status.until", { time: slot.ends_at })}
                    </span>
                  </span>
                  <span className="grid min-w-0 gap-2">
                    <span className="text-small text-sub">
                      {t("booking.pair", { number: slot.number })}
                    </span>
                    <SlotState state={state} mine={mine} by={booking?.by ?? null} over={over} />
                    {state === "booking" && booking?.purpose ? (
                      <span className="text-small break-words text-sub">{booking.purpose}</span>
                    ) : null}
                  </span>
                  {canBook && !over && state === "free" && !open ? (
                    <Button
                      variant="quiet"
                      className="col-start-2 -ml-10 justify-self-start px-10"
                      aria-label={t("booking.bookPair", { number: slot.number, time })}
                      onClick={() => {
                        setTapped(true);
                        setPicking(slot.number);
                        setProblem(null);
                      }}
                    >
                      {t("booking.book")}
                    </Button>
                  ) : canBook && !over && mine && booking ? (
                    <Button
                      variant="quiet"
                      className="col-start-2 -ml-10 justify-self-start px-10"
                      loading={busy === slot.number}
                      aria-label={t("booking.cancelPair", { number: slot.number })}
                      onClick={() => void cancel(slot, booking.id)}
                    >
                      {t("booking.cancel")}
                    </Button>
                  ) : null}
                </div>
                {open ? (
                  <form
                    ref={formRef}
                    onSubmit={(event) => void book(event, slot)}
                    className="grid gap-8"
                  >
                    <TextField
                      label={t("booking.purpose")}
                      hint={t("booking.purposeHint")}
                      value={purpose}
                      maxLength={PURPOSE_MAX}
                      autoFocus={tapped}
                      onChange={(event) => setPurpose(event.target.value)}
                    />
                    <div className="flex flex-wrap gap-8">
                      <Button type="submit" loading={busy === slot.number}>
                        {t("booking.bookPair", { number: slot.number, time })}
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setPicking(null);
                          setProblem(null);
                        }}
                      >
                        {t("action.cancel")}
                      </Button>
                    </div>
                  </form>
                ) : null}
                {problem?.slot === slot.number ? (
                  <p role="alert" className="text-small text-pretty text-busy">
                    {problem.text}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

function SlotState({
  state,
  mine,
  by,
  over,
}: {
  state: BookingCell["state"];
  mine: boolean;
  by: string | null;
  over: boolean;
}) {
  const { t } = useLocale();
  if (state === "free") {
    return (
      <span
        className={cx(
          "inline-flex items-center gap-6 text-body font-semibold",
          over ? "text-sub" : "text-free-text",
        )}
      >
        {over ? null : <StatusFreeIcon className="shrink-0 text-free" />}
        {over ? t("booking.over") : t("booking.free")}
      </span>
    );
  }
  const label =
    state === "lesson"
      ? t("booking.lesson")
      : mine
        ? t("booking.mine")
        : by
          ? t("booking.by", { name: by })
          : t("booking.taken");
  return (
    <span className="inline-flex min-w-0 items-center gap-6 text-body font-semibold text-ink">
      <StatusBusyIcon className="shrink-0 text-busy" />
      <span className="min-w-0 break-words">{label}</span>
    </span>
  );
}
