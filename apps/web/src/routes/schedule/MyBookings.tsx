import type { BookingOut, RoomOut } from "@nova/api-client";
import { Link } from "@tanstack/react-router";
import { useEffect, useId, useState } from "react";
import { bookingsApi, structureApi } from "../../lib/authStore";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { useAuth } from "../../lib/useAuth";
import { formatDayMonth } from "../../lib/weeks";
import { RoomPlate } from "../../ui/RoomPlate";

/**
 * The booker's own upcoming bookings (DF2 tail): a teacher, curator or the university
 * admin books a room from the map, but until now had no list of them here — only one
 * room's card at a time showed it. Nothing renders for a role that can't book, or with
 * no active booking.
 */
export function MyBookings() {
  const { t, locale } = useLocale();
  const { me } = useAuth();
  const canBook =
    me?.kind === "user" &&
    (me.role === "teacher" || me.role === "curator" || me.role === "university_admin");
  const headingId = useId();
  const [bookings, setBookings] = useState<BookingOut[] | null>(null);
  const [rooms, setRooms] = useState<readonly RoomOut[]>([]);

  useEffect(() => {
    if (!canBook) return;
    let cancelled = false;
    Promise.all([bookingsApi.mine(), structureApi.listRooms()])
      .then(([mine, allRooms]) => {
        if (cancelled) return;
        setBookings(mine);
        setRooms(allRooms);
      })
      .catch(() => {
        // A secondary block under the week's timetable: a failed load just stays empty
        // rather than breaking the page the booker came here for.
        if (!cancelled) setBookings([]);
      });
    return () => {
      cancelled = true;
    };
  }, [canBook]);

  if (!canBook || !bookings || bookings.length === 0) return null;
  const roomName = (id: string) => rooms.find((room) => room.id === id)?.name ?? "";

  return (
    <section aria-labelledby={headingId} className="grid gap-8">
      <h2 id={headingId} className="text-body font-semibold text-ink">
        {t("booking.list.title")}
      </h2>
      <ol className="grid gap-4 stack:grid-cols-[repeat(auto-fit,minmax(16rem,1fr))]">
        {bookings.map((booking) => (
          <li
            key={booking.id}
            className="grid gap-6 rounded-md bg-surface p-10 inset-ring inset-ring-line"
          >
            <div className="flex items-start justify-between gap-8">
              <div className="grid min-w-0 gap-2">
                <p className="text-small font-semibold text-ink tabular-nums">
                  {formatDayMonth(booking.date, locale)}
                </p>
                <p className="text-small text-sub tabular-nums">
                  {booking.starts_at}–{booking.ends_at}
                </p>
              </div>
              <Link
                to="/map"
                search={{ room: booking.room_id }}
                className={cx(
                  "group flex min-w-0 shrink-0 rounded-sm transition-transform duration-press ease-out",
                  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal",
                  "active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100",
                )}
              >
                <RoomPlate
                  number={roomName(booking.room_id)}
                  caption={t("schedule.onMap")}
                  className="transition-colors duration-state ease-out group-hover:bg-signal group-hover:[&>span]:text-on-signal"
                />
              </Link>
            </div>
            {booking.purpose ? (
              <p className="text-small text-pretty break-words text-sub">{booking.purpose}</p>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
}
