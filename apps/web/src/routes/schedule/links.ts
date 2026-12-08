/**
 * Deep link into the timetable: `/schedule?group=<id>&week=<n>`. `week` is the
 * education week number of the term (1, 2, ...) and optional; without it the
 * current week opens.
 *
 * For callers:  <Link to="/schedule" search={scheduleSearch({ group, week })} />
 */
export interface ScheduleSearch {
  group?: string;
  week?: number;
}

function weekNumber(value: unknown): number | undefined {
  const number = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  return typeof number === "number" && Number.isInteger(number) && number > 0 ? number : undefined;
}

/** Router `validateSearch`: strings for the group, a positive integer for the week. */
export function validateScheduleSearch(search: Record<string, unknown>): ScheduleSearch {
  const result: ScheduleSearch = {};
  const value = search["group"];
  const group = typeof value === "number" ? String(value) : value;
  if (typeof group === "string" && group !== "") result.group = group;
  const week = weekNumber(search["week"]);
  if (week !== undefined) result.week = week;
  return result;
}

/** Search object for `/schedule`; invalid or empty parts are dropped. */
export function scheduleSearch(parts: ScheduleSearch): ScheduleSearch {
  return validateScheduleSearch({ ...parts });
}
