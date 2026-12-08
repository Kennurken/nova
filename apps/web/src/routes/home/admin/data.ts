import type { LessonOut, TermOut } from "@nova/api-client";
import type { HomeApi } from "../useHomeLoad";
import { currentTerm } from "../HomeHero";

const PAGE = 200;

/**
 * Reads every page of a list endpoint. Stops on a short page, on a page the server did not
 * cut to `limit`, or when a page brings nothing new (a server that ignores `offset`).
 */
export async function pageAll<T extends { id: string }>(
  fetchPage: (limit: number, offset: number) => Promise<T[]>,
  limit = PAGE,
): Promise<T[]> {
  const seen = new Map<string, T>();
  for (let offset = 0; ; offset += limit) {
    const page = await fetchPage(limit, offset);
    const before = seen.size;
    for (const row of page) seen.set(row.id, row);
    if (page.length < limit || page.length > limit || seen.size === before) break;
  }
  return [...seen.values()];
}

export interface TermLessons {
  term: TermOut | undefined;
  lessons: LessonOut[];
}

/** The term running on `iso` and all of its lessons. */
export async function loadTermLessons(api: HomeApi, iso: string): Promise<TermLessons> {
  const terms = await api.structure.listTerms({ on: iso });
  const term = currentTerm(terms);
  if (!term) return { term, lessons: [] };
  const lessons = await pageAll((limit, offset) =>
    api.structure.listLessons({ term_id: term.id, limit, offset }),
  );
  return { term, lessons };
}

/** Time since `iso` in the interface language ("2 hours ago"). */
export function formatAgo(iso: string, locale: string, nowMs: number): string {
  const seconds = Math.round((Date.parse(iso) - nowMs) / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [
    ["day", 86_400],
    ["hour", 3_600],
    ["minute", 60],
  ];
  for (const [unit, size] of steps) {
    if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
  }
  return rtf.format(0, "minute");
}
