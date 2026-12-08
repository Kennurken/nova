/**
 * Deep link into the journal: `/grades?group=<id>&subject=<id>&term=<id>&date=YYYY-MM-DD`.
 * Every part is optional; unknown ids fall back to the normal pickers.
 *
 * For callers:  <Link to="/grades" search={journalSearch({ group, subject, date })} />
 */
export interface JournalSearch {
  group?: string;
  subject?: string;
  term?: string;
  date?: string;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function text(value: unknown): string | undefined {
  // The router's JSON-ish search parser turns a numeric id into a number.
  if (typeof value === "number") return String(value);
  return typeof value === "string" && value !== "" ? value : undefined;
}

/** Router `validateSearch`: keeps only well-formed values, never throws. */
export function validateJournalSearch(search: Record<string, unknown>): JournalSearch {
  const date = text(search["date"]);
  return compact({
    group: text(search["group"]),
    subject: text(search["subject"]),
    term: text(search["term"]),
    date: date && DATE.test(date) ? date : undefined,
  });
}

function compact(search: {
  [K in keyof JournalSearch]: JournalSearch[K] | undefined;
}): JournalSearch {
  const result: JournalSearch = {};
  if (search.group) result.group = search.group;
  if (search.subject) result.subject = search.subject;
  if (search.term) result.term = search.term;
  if (search.date) result.date = search.date;
  return result;
}

/** Search object for `/grades`; empty or `undefined` values are dropped. */
export function journalSearch(parts: {
  [K in keyof JournalSearch]?: JournalSearch[K] | undefined;
}): JournalSearch {
  return validateJournalSearch({ ...parts });
}
