import type { GradeEventOut, GradeKind, GradeOut } from "@nova/api-client";
import type { HomeApi } from "./useHomeLoad";

/** Grades of one kind in one group and subject entered within this gap of each other are one batch. */
export const BATCH_GAP_MS = 30 * 60 * 1000;
/** Entries a home list shows. */
export const ENTRY_LIMIT = 6;
/** The newest grades looked at to find that many entries. */
export const GRADE_WINDOW = 300;
/** Most history requests one list may make. */
export const MAX_HISTORY_CALLS = 12;

/** Several grades put in together: one teacher, one class, one sitting. */
export interface BatchEntry {
  type: "batch";
  groupId: string;
  subjectId: string;
  termId: string;
  gradeKind: GradeKind;
  /** The class date; `null` for a milestone. */
  heldOn: string | null;
  count: number;
  /** Mean of the points. */
  average: number;
  /** When the newest grade of the batch was entered, ISO. */
  latestAt: string;
  gradeIds: string[];
  /** Last event of the newest grade: who put the batch in. `null` while its history is unknown. */
  actor: GradeEventOut | null;
}

/** One grade changed after it was first put in. */
export interface CorrectionEntry {
  type: "correction";
  grade: GradeOut;
  latestAt: string;
  /** The last event of the grade. */
  event: GradeEventOut;
  was: number | null;
  now: number;
  reason: string | null;
}

export type ChangeEntry = BatchEntry | CorrectionEntry;

const byNewest = (a: GradeOut, b: GradeOut) => b.updated_at.localeCompare(a.updated_at);

const keyOf = (g: GradeOut) =>
  [g.group_id, g.subject_id, g.term_id, g.kind, g.held_on ?? ""].join("|");

/**
 * Splits grades (newest first) into runs: same group, subject, kind and class date, each
 * grade at most `BATCH_GAP_MS` older than the one before it. Runs come newest first.
 */
export function groupRuns(sorted: readonly GradeOut[]): GradeOut[][] {
  const open = new Map<string, GradeOut[]>();
  const runs: GradeOut[][] = [];
  for (const grade of sorted) {
    const key = keyOf(grade);
    const run = open.get(key);
    const last = run?.[run.length - 1];
    if (run && last && Date.parse(last.updated_at) - Date.parse(grade.updated_at) <= BATCH_GAP_MS) {
      run.push(grade);
    } else {
      const next = [grade];
      open.set(key, next);
      runs.push(next);
    }
  }
  return runs.sort((a, b) => byNewest(a[0] as GradeOut, b[0] as GradeOut));
}

export interface Built {
  entries: ChangeEntry[];
  /** Grades whose history would sharpen the result (actor, correction); not fetched yet. */
  need: string[];
}

/**
 * The newest `limit` entries. `events` holds the histories fetched so far (oldest event first),
 * by grade id: the newest grade of a run tells who entered it, and a grade with more than one
 * event is a correction, split out of its batch.
 */
export function buildEntries(
  grades: readonly GradeOut[],
  events: ReadonlyMap<string, readonly GradeEventOut[]>,
  limit = ENTRY_LIMIT,
): Built {
  let pool = [...grades].sort(byNewest);
  const entries: ChangeEntry[] = [];
  const need: string[] = [];
  while (entries.length < limit && pool.length > 0) {
    const run = groupRuns(pool)[0] as GradeOut[];
    const head = run[0] as GradeOut;
    const history = events.get(head.id);
    if (!history && !need.includes(head.id)) need.push(head.id);
    const last = history?.[history.length - 1] ?? null;
    if (history && history.length > 1 && last) {
      entries.push({
        type: "correction",
        grade: head,
        latestAt: head.updated_at,
        event: last,
        was: last.old_points,
        now: last.new_points,
        reason: last.reason,
      });
      pool = pool.filter((g) => g.id !== head.id);
      continue;
    }
    entries.push({
      type: "batch",
      groupId: head.group_id,
      subjectId: head.subject_id,
      termId: head.term_id,
      gradeKind: head.kind,
      heldOn: head.held_on,
      count: run.length,
      average: run.reduce((sum, g) => sum + g.points, 0) / run.length,
      latestAt: head.updated_at,
      gradeIds: run.map((g) => g.id),
      actor: last,
    });
    const taken = new Set(run.map((g) => g.id));
    pool = pool.filter((g) => !taken.has(g.id));
  }
  return { entries, need };
}

/**
 * Entries for the newest grades, with at most `MAX_HISTORY_CALLS` history requests: the
 * newest grade of each run, then (if one of them was a correction) the next ones.
 */
export async function loadEntries(
  api: Pick<HomeApi, "grades">,
  grades: readonly GradeOut[],
  limit = ENTRY_LIMIT,
): Promise<ChangeEntry[]> {
  const window = [...grades].sort(byNewest).slice(0, GRADE_WINDOW);
  const events = new Map<string, GradeEventOut[]>();
  for (let round = 0; round < 4; round += 1) {
    const todo = buildEntries(window, events, limit)
      .need.filter((id) => !events.has(id))
      .slice(0, MAX_HISTORY_CALLS - events.size);
    if (todo.length === 0) break;
    const histories = await Promise.all(todo.map((id) => api.grades.history(id)));
    todo.forEach((id, i) =>
      events.set(
        id,
        [...(histories[i]?.events ?? [])].sort((a, b) => a.seq - b.seq),
      ),
    );
  }
  return buildEntries(window, events, limit).entries;
}

/** "Соколова Ирина Викторовна" becomes "Соколова И. В."; a single word stays as it is. */
export function shortName(fullName: string | null | undefined): string | null {
  const parts = (fullName ?? "").trim().split(/\s+/).filter(Boolean);
  const [surname, ...rest] = parts;
  if (!surname) return null;
  return [surname, ...rest.map((p) => `${[...p][0]?.toUpperCase()}.`)].join(" ");
}

/** The plural form key (`one`, `few`, `many`, `other`) of `count` in `locale`. */
export function pluralForm(locale: string, count: number): "one" | "few" | "many" | "other" {
  const form = new Intl.PluralRules(locale).select(count);
  return form === "zero" || form === "two" ? "other" : form;
}

/** Where an entry lives in the journal: the group, subject, term, kind and class date. */
export function entryTarget(entry: ChangeEntry) {
  if (entry.type === "correction") {
    const g = entry.grade;
    return {
      groupId: g.group_id,
      subjectId: g.subject_id,
      termId: g.term_id,
      kind: g.kind,
      heldOn: g.held_on,
    };
  }
  return {
    groupId: entry.groupId,
    subjectId: entry.subjectId,
    termId: entry.termId,
    kind: entry.gradeKind,
    heldOn: entry.heldOn,
  };
}

/** Stable list key of an entry. */
export const entryKey = (entry: ChangeEntry): string =>
  entry.type === "correction" ? entry.grade.id : (entry.gradeIds[0] ?? "");
