/** Deep link into the rating: `/rating?group=<id>&term=<id>`, both optional. */
export interface RatingSearch {
  group?: string;
  term?: string;
}

/** Router `validateSearch`: keeps only non-empty ids, never throws. */
export function validateRatingSearch(search: Record<string, unknown>): RatingSearch {
  const out: RatingSearch = {};
  for (const key of ["group", "term"] as const) {
    const value = search[key];
    if (typeof value === "string" && value !== "") out[key] = value;
  }
  return out;
}
