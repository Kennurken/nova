import type { MessageKey } from "@nova/i18n";
import type { Translate } from "./prefs";
import { dayMonth, isoWeekday, minutesOf, type CampusNow, type NextLesson } from "./time";

export const weekdayLong = (date: string) => `weekdayLong.${isoWeekday(date)}` as MessageKey;
export const weekdayShort = (date: string) => `weekday.${isoWeekday(date)}` as MessageKey;

/** "in 25 min", "on now, 40 min left", "Tomorrow". The start time stands beside it. */
export function countdown(next: NextLesson, now: CampusNow, t: Translate): string {
  const { lesson, offset, current, date } = next;
  if (current) {
    return t("homeStudent.nowLeft", { minutes: minutesOf(lesson.ends_at) - now.minute });
  }
  if (offset === 0) {
    const left = minutesOf(lesson.starts_at) - now.minute;
    const hours = Math.floor(left / 60);
    const minutes = left % 60;
    if (hours === 0) return t("homeStudent.inMinutes", { minutes });
    if (minutes === 0) return t("homeStudent.inHoursOnly", { hours });
    return t("homeStudent.inHours", { hours, minutes });
  }
  if (offset === 1) return t("mobile.tomorrow");
  return t("mobile.dayOn", { day: t(weekdayLong(date)), date: dayMonth(date) });
}

/** Names come surname first: the greeting uses the given name. */
export const givenName = (fullName: string | null) => {
  const parts = (fullName ?? "").trim().split(/\s+/);
  return parts[1] ?? parts[0] ?? "";
};

/** "Абенов Ерлан Маратович" as "Абенов Е. М." */
export function shortName(fullName: string | null): string {
  const [surname = "", ...rest] = (fullName ?? "").trim().split(/\s+/);
  return [surname, ...rest.map((part) => `${part.charAt(0)}.`)].join(" ");
}
