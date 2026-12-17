/**
 * The university's clock (DF2): Kazakhstan has one time zone, UTC+5, since 1 March 2024,
 * and the API counts "today" and "this pair is over" by it, wherever the browser is.
 */
const OFFSET_MINUTES = 5 * 60;

/** The university's local date (`YYYY-MM-DD`) and minute of the day at `now`. */
export function campusNow(now: Date = new Date()): { date: string; minute: number } {
  const shifted = new Date(now.getTime() + OFFSET_MINUTES * 60_000);
  return {
    date: shifted.toISOString().slice(0, 10),
    minute: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
  };
}

/** `HH:MM` as minutes since midnight. */
export function minutesOfDay(hhmm: string): number {
  return Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
}
