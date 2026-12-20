/** The student's term, timetable and grades: loaded once, shared by every tab. */
import type { GradeOut, LessonOut, SubjectOut, TermOut } from "@nova/api-client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AppState } from "react-native";
import { usePrefs } from "./prefs";
import { api } from "./session";
import { campusNow, type CampusNow } from "./time";

export interface Study {
  term: TermOut | undefined;
  lessons: LessonOut[];
  grades: GradeOut[];
  subjects: SubjectOut[];
}

interface StudyState {
  data: Study | null;
  /** The last load failed; `data` then still holds the earlier answer, if there was one. */
  failed: boolean;
  refreshing: boolean;
  refresh(): Promise<void>;
  now: CampusNow;
}

const Context = createContext<StudyState | null>(null);

async function load(): Promise<Study> {
  const terms = await api.structure.listTerms({ on: campusNow().date });
  const term = terms.find((t) => t.week !== null) ?? terms[0];
  if (!term) return { term, lessons: [], grades: [], subjects: [] };
  const [lessons, grades, subjects] = await Promise.all([
    api.structure.listLessons({ term_id: term.id }),
    api.grades.list({ term_id: term.id }),
    api.structure.listSubjects(),
  ]);
  return { term, lessons, grades, subjects };
}

/** Ticks on the minute, and at once when the app comes back to the screen. */
function useCampusNow(): CampusNow {
  const [now, setNow] = useState(() => campusNow());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      clearTimeout(timer);
      setNow(campusNow());
      timer = setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
    };
    tick();
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") tick();
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, []);
  return now;
}

export function StudyProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Study | null>(null);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const now = useCampusNow();
  const { locale } = usePrefs();
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const next = await load();
      if (!alive.current) return;
      setData(next);
      setFailed(false);
    } catch {
      if (alive.current) setFailed(true);
    } finally {
      if (alive.current) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  // The server names terms and subjects in the language asked for.
  useEffect(() => void refresh(), [locale, refresh]);

  const value = useMemo(
    () => ({ data, failed, refreshing, refresh, now }),
    [data, failed, refreshing, refresh, now],
  );
  return <Context value={value}>{children}</Context>;
}

export function useStudy(): StudyState {
  const study = useContext(Context);
  if (!study) throw new Error("useStudy outside StudyProvider");
  return study;
}
