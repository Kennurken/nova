/**
 * Deep link into the students screen: `/students?group=<id>` opens that group's list.
 *
 * For callers:  <Link to="/students" search={studentsSearch({ group })} />
 */
export interface StudentsSearch {
  group?: string;
}

/** Router `validateSearch`: keeps only a non-empty string, never throws. */
export function validateStudentsSearch(search: Record<string, unknown>): StudentsSearch {
  const value = search["group"];
  // The router's JSON-ish search parser turns a numeric id into a number.
  const group = typeof value === "number" ? String(value) : value;
  return typeof group === "string" && group !== "" ? { group } : {};
}

/** Search object for `/students`; an empty group is dropped. */
export function studentsSearch(parts: StudentsSearch): StudentsSearch {
  return validateStudentsSearch({ ...parts });
}
