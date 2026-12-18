import { useCallback, useEffect, useState, type DependencyList } from "react";
import {
  authApi,
  forecastApi,
  gradesApi,
  profilesApi,
  ratingsApi,
  structureApi,
  studentsApi,
} from "../../lib/authStore";
import { useLocale } from "../../lib/i18n";
import { todayIso } from "../../lib/weeks";

/** The typed API clients a home block may call. The same singletons the other screens use. */
export const homeApi = {
  auth: authApi,
  structure: structureApi,
  grades: gradesApi,
  students: studentsApi,
  profiles: profilesApi,
  ratings: ratingsApi,
  forecast: forecastApi,
};
export type HomeApi = typeof homeApi;

export type HomeLoadState = "loading" | "ready" | "error";

export interface HomeLoad<T> {
  state: HomeLoadState;
  data?: T;
  /** Loads again from scratch: the block goes back to `loading`. */
  retry(): void;
}

interface Request {
  deps: DependencyList;
  locale: string;
}

interface Settled<T> {
  request: Request;
  ok: boolean;
  data?: T;
}

const sameDeps = (a: DependencyList, b: DependencyList) =>
  a.length === b.length && a.every((value, i) => Object.is(value, b[i]));

/**
 * Loads the data of one home block. `load` runs on mount and again whenever one of
 * `deps` changes or `retry()` is called; a result that arrives after that is dropped.
 * One block, one hook: blocks load in parallel and fail on their own.
 *
 * A language switch loads it again too (names come back translated), quietly: the block
 * keeps its content in the old language until the new answer lands, no skeleton.
 *
 *   const { state, data, retry } = useHomeLoad((api) => api.structure.listTerms(), []);
 *   <HomeBlock state={state} onRetry={retry} ...>
 */
export function useHomeLoad<T>(
  load: (api: HomeApi) => Promise<T>,
  deps: DependencyList,
): HomeLoad<T> {
  const { locale } = useLocale();
  // One request object per (deps, language, retry): a result carries the request it answers.
  const [request, setRequest] = useState<Request>({ deps, locale });
  const [settled, setSettled] = useState<Settled<T> | null>(null);
  if (!sameDeps(request.deps, deps) || request.locale !== locale) setRequest({ deps, locale });

  useEffect(() => {
    let current = true;
    load(homeApi).then(
      (data) => current && setSettled({ request, ok: true, data }),
      () => current && setSettled({ request, ok: false }),
    );
    return () => {
      current = false;
    };
    // `load` is a fresh closure on every render; `request` already follows `deps`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);

  const retry = useCallback(() => setRequest((r) => ({ deps: r.deps, locale: r.locale })), []);

  if (settled?.request !== request) {
    // Only the language changed: show the last good content while the new one loads.
    const relabel =
      settled?.ok === true &&
      settled.request.locale !== request.locale &&
      sameDeps(settled.request.deps, request.deps);
    if (relabel) return { state: "ready", data: settled.data as T, retry };
    return { state: "loading", retry };
  }
  if (!settled.ok) return { state: "error", retry };
  return { state: "ready", data: settled.data as T, retry };
}

function minutesNow(): number {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
}

export interface Today {
  /** `YYYY-MM-DD` where the browser is. */
  iso: string;
  /** Minutes since local midnight, refreshed every minute. */
  nowMinutes: number;
}

/**
 * "Today" as the schedule, the grade journal and the map see it: the browser's local date
 * and clock (`todayIso` from `lib/weeks`). The demo data is built around the same clock
 * (demo grades run up to yesterday), so a block that asks for "today's lessons" and a
 * block that asks for "recent grades" agree. Re-renders each minute and at midnight.
 */
export function useToday(): Today {
  const [now, setNow] = useState(() => ({ iso: todayIso(), nowMinutes: minutesNow() }));
  useEffect(() => {
    const id = setInterval(() => setNow({ iso: todayIso(), nowMinutes: minutesNow() }), 60_000);
    return () => clearInterval(id);
  }, []);
  return now;
}
