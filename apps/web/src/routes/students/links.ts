/**
 * Deep link into the students screen: `/students?group=<id>` opens that group's list,
 * `group=all` searches across every group of mine, `student=<id>` opens a card.
 *
 * For callers:  <Link to="/students" search={studentsSearch({ group, student })} />
 */
export interface StudentsSearch {
  group?: string;
  student?: string;
}

/** The group value meaning "all my groups" instead of one of them. */
export const ALL_GROUPS = "all";

/** The router's JSON-ish search parser turns a numeric id into a number. */
function idParam(value: unknown): string | undefined {
  const id = typeof value === "number" ? String(value) : value;
  return typeof id === "string" && id !== "" ? id : undefined;
}

/** Router `validateSearch`: keeps only non-empty strings, never throws. */
export function validateStudentsSearch(search: Record<string, unknown>): StudentsSearch {
  const group = idParam(search["group"]);
  const student = idParam(search["student"]);
  return { ...(group ? { group } : {}), ...(student ? { student } : {}) };
}

/** Search object for `/students`; empty values are dropped. */
export function studentsSearch(parts: StudentsSearch): StudentsSearch {
  return validateStudentsSearch({ ...parts });
}
