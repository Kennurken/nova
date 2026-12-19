import type { TermOut } from "@nova/api-client";

/** The term that is running today, or the first one the server returned. */
export function currentTerm(terms: readonly TermOut[]): TermOut | undefined {
  return terms.find((term) => term.week !== null) ?? terms[0];
}
