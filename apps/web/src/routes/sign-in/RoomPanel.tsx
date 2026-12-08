import { useEffect, useMemo, useRef } from "react";
import type { LessonOut } from "@nova/api-client";
import { UNIVERSITY, LESSONS, TERMS } from "../../demo/university";
import { useLocale } from "../../lib/i18n";
import { animate } from "../../lib/motion";
import { floorOf, lessonsOn, minutesOf, roomNow } from "../../lib/roomStatus";
import { addDaysIso, todayIso } from "../../lib/weeks";
import { RoomPlate } from "../../ui/RoomPlate";

interface NextRoom {
  lesson: LessonOut;
  /** 0 = today, then days ahead. */
  offset: number;
  date: string;
  status: "free" | "soon" | "busy";
  until: string | null;
}

/** The next lesson of the demo university that has a room: today if one is left, else the coming days. */
function findNext(now: Date): NextRoom | null {
  const minutes = now.getHours() * 60 + now.getMinutes();
  const today = todayIso();
  for (let offset = 0; offset < 8; offset++) {
    const date = addDaysIso(today, offset);
    const term = TERMS.find(
      (candidate) => date >= candidate.starts_on && date <= candidate.ends_on,
    );
    if (!term) continue;
    const todays = lessonsOn(
      LESSONS.filter((lesson) => lesson.term.id === term.id),
      term,
      date,
    ).filter((lesson) => lesson.room);
    const upcoming = todays.find((lesson) => offset > 0 || minutesOf(lesson.starts_at) > minutes);
    if (!upcoming?.room) continue;
    if (offset > 0) {
      return { lesson: upcoming, offset, date, status: "free", until: null };
    }
    const here = roomNow(upcoming.room.id, todays, minutes);
    return { lesson: upcoming, offset, date, status: here.status, until: here.until };
  }
  return null;
}

/** Demo build only: a live door plate and a line from the demo university's own timetable. */
export function RoomPanel() {
  const { t, locale } = useLocale();
  const next = useMemo(() => findNext(new Date()), []);
  const plate = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);

  // The plate switches on first, then the line fades in. The final state is the CSS one.
  useEffect(() => {
    const lit = plate.current
      ? animate(
          plate.current,
          [
            { opacity: 0, transform: "scale(0.96)" },
            { opacity: 0.35, transform: "scale(0.98)", offset: 0.25 },
            { opacity: 0.2, transform: "scale(0.98)", offset: 0.4 },
            { opacity: 1, transform: "scale(1)" },
          ],
          { duration: 480 },
        )
      : null;
    const text = line.current
      ? animate(
          line.current,
          [
            { opacity: 0, transform: "translateY(8px)" },
            { opacity: 1, transform: "translateY(0)" },
          ],
          { duration: "enter", delay: 480 },
        )
      : null;
    return () => {
      lit?.cancel();
      text?.cancel();
    };
  }, []);

  if (!next?.lesson.room) return null;
  const room = next.lesson.room;
  const time = (hhmm: string | null) => hhmm?.slice(0, 5) ?? "";
  const day = new Intl.DateTimeFormat(locale, { weekday: "long" }).format(
    new Date(`${next.date}T12:00:00`),
  );

  let title: string;
  let detail: string;
  if (next.offset > 0) {
    title = t("signIn.panel.later", { room: room.name });
    detail = t("signIn.panel.laterAt", { day, time: time(next.lesson.starts_at) });
  } else {
    title = t("signIn.panel.next", { room: room.name });
    detail = t(`signIn.panel.${next.status}`, { time: time(next.until) });
  }

  return (
    <div className="relative flex items-center gap-24">
      <div ref={plate}>
        <RoomPlate
          number={room.name}
          size="xl"
          caption={t("signIn.panel.floor", { floor: floorOf(room.name) })}
          className="shadow-glow"
        />
      </div>
      <div ref={line} className="grid gap-4">
        <p className="text-brand font-bold">{title}</p>
        <p className="text-on-grad-sub">{detail}</p>
        <p className="text-small text-on-grad-sub">{UNIVERSITY.name}</p>
      </div>
    </div>
  );
}
