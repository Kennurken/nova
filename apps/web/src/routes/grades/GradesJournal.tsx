import type { GradeOut, LessonOut, MemberOut, MilestoneKind, TermOut } from "@nova/api-client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { gradesApi, structureApi } from "../../lib/authStore";
import { useLocale } from "../../lib/i18n";
import { prefersReducedMotion } from "../../lib/motion";
import { readLastJournal, writeLastJournal } from "../../lib/prefs";
import { useAuth } from "../../lib/useAuth";
import { formatDayMonth, occurrencesOf, todayIso } from "../../lib/weeks";
import { JournalGridSkeleton } from "../../ui/PageSkeletons";
import { PageHeader } from "../../ui/PageHeader";
import { Panel } from "../../ui/Panel";
import { Select } from "../../ui/Select";
import { EmptyState, ErrorState } from "../../ui/States";
import { toast } from "../../ui/Toast";
import { GradeCell } from "./GradeCell";
import { GradeHistoryPanel } from "./GradeHistoryPanel";
import { JournalTable, type JournalColumn, type JournalRow } from "./JournalTable";
import type { JournalSearch } from "./links";
import { displayName, shortNames } from "./names";

interface LessonColumn {
  lesson: LessonOut;
  heldOn: string;
}

const MILESTONE_KINDS: readonly MilestoneKind[] = ["midterm1", "midterm2", "exam"];

/** `01.12` in Russian and Kazakh; `1 Dec` in English, where `12/01` reads as January. */
function journalDate(iso: string, locale: string): string {
  if (locale !== "en") return formatDayMonth(iso, locale);
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

const gradeKey = (grade: GradeOut) =>
  grade.kind === "class"
    ? `${grade.student_id}|${grade.lesson_id}|${grade.held_on}`
    : `${grade.student_id}|${grade.kind}`;

const HIGHLIGHT_MS = 1200;

export interface GradesJournalProps {
  /** Selection from the URL (`/grades?group=..`), read once on mount. Unknown ids are ignored. */
  initial?: JournalSearch;
  /** Called with the current selection whenever it settles, to write it back to the URL. */
  onSelectionChange?: (selection: JournalSearch) => void;
}

export function GradesJournal({ initial, onSelectionChange }: GradesJournalProps = {}) {
  const { t, locale } = useLocale();
  const { me } = useAuth();
  const accountId = me?.kind === "user" ? me.id : undefined;
  // A link wins; without one the journal opens where this person left it (A20).
  const [seed] = useState<JournalSearch>(() => {
    if (initial?.group || initial?.subject) return initial;
    const last = accountId ? readLastJournal(accountId) : null;
    return last ? { ...last, ...initial } : (initial ?? {});
  });

  /**
   * Mirrors `services/api/app/api/grades.py`'s own check (`writes_everywhere` or
   * `may_teach` + "it's this lesson's teacher"), not the coarser `GRADES_WRITE`
   * permission: a curator or the dean's office reads a group's whole timetable but may
   * only write the lessons they personally teach, same as anyone else. Checking by role
   * alone would render every cell editable and have most of them answer 403.
   */
  function canEditLesson(lesson: LessonOut): boolean {
    if (!me || me.kind !== "user") return false;
    return me.role === "university_admin" || lesson.teacher.id === me.id;
  }

  const [terms, setTerms] = useState<TermOut[] | null>(null);
  const [termsError, setTermsError] = useState(false);
  const [termId, setTermId] = useState<string>("");
  const [lessons, setLessons] = useState<LessonOut[] | null>(null);
  const [lessonsError, setLessonsError] = useState(false);
  const [groupChoice, setGroupId] = useState<string>(seed.group ?? "");
  const [subjectChoice, setSubjectId] = useState<string>(seed.subject ?? "");
  // The date a link asked for: scrolled to and flashed once, dropped when the pickers change.
  const [focusDate, setFocusDate] = useState<string | undefined>(seed.date);
  const focusTarget = useRef<HTMLElement | null>(null);
  const focused = useRef(false);
  const [members, setMembers] = useState<MemberOut[] | null>(null);
  const [grades, setGrades] = useState<Map<string, GradeOut>>(new Map());
  const [loadingTable, setLoadingTable] = useState(false);
  const tableLocale = useRef<string>(locale);
  const [tableError, setTableError] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [history, setHistory] = useState<{ gradeId: string; returnTo: HTMLElement | null } | null>(
    null,
  );

  const today = todayIso();

  // Names (terms, subjects, students) come back in the interface language where the API
  // translates them (the demo does): a language switch loads them again. The old ones stay
  // on screen until the new ones land, and the chosen term, group and subject stay put.
  const termPlaced = useRef(false);
  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const result = await structureApi.listTerms({ on: today });
        if (cancelled) return;
        setTermsError(false);
        setTerms(result);
        if (termPlaced.current) return;
        termPlaced.current = true;
        const current = result.find((term) => term.week !== null) ?? result[0];
        const wanted = seed.term ? result.find((term) => term.id === seed.term) : undefined;
        if (wanted ?? current) setTermId((wanted ?? current)?.id ?? "");
      } catch {
        if (!cancelled) setTermsError(true);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [today, reloadTick, seed.term, locale]);

  useEffect(() => {
    if (!termId) return;
    let cancelled = false;
    async function load() {
      try {
        const result = await structureApi.listLessons({ term_id: termId });
        if (!cancelled) {
          setLessonsError(false);
          setLessons(result);
        }
      } catch {
        if (!cancelled) setLessonsError(true);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [termId, reloadTick, locale]);

  const groups = useMemo(() => {
    const byId = new Map<string, string>();
    for (const lesson of lessons ?? []) byId.set(lesson.group.id, lesson.group.code);
    return [...byId.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [lessons]);

  // A link can name a group or subject that doesn't exist (or isn't this person's):
  // once the lessons are known those fall back to the empty picker.
  const haveLessons = lessons !== null;
  const groupId = lessons && !groups.some(([id]) => id === groupChoice) ? "" : groupChoice;

  const subjects = useMemo(() => {
    const byId = new Map<string, string>();
    for (const lesson of lessons ?? []) {
      if (groupId && lesson.group.id !== groupId) continue;
      byId.set(lesson.subject.id, lesson.subject.name);
    }
    return [...byId.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [lessons, groupId]);

  const subjectId = lessons && !subjects.some(([id]) => id === subjectChoice) ? "" : subjectChoice;

  const term = terms?.find((candidate) => candidate.id === termId);
  const matchingLessons = useMemo(
    () => (lessons ?? []).filter((l) => l.group.id === groupId && l.subject.id === subjectId),
    [lessons, groupId, subjectId],
  );

  const columns = useMemo(() => {
    if (!term) return [];
    const result: LessonColumn[] = [];
    for (const lesson of matchingLessons) {
      for (const heldOn of occurrencesOf(
        term.starts_on,
        term.ends_on,
        lesson.weekday,
        lesson.week_parity,
      )) {
        if (heldOn <= today) result.push({ lesson, heldOn });
      }
    }
    return result.sort((a, b) =>
      a.heldOn === b.heldOn
        ? a.lesson.id.localeCompare(b.lesson.id)
        : a.heldOn.localeCompare(b.heldOn),
    );
  }, [term, matchingLessons, today]);

  useEffect(() => {
    if (!haveLessons || !groupId || !subjectId || !termId) return;
    let cancelled = false;
    // Same table in another language: no skeleton, the names change in place.
    const quiet = tableLocale.current !== locale;
    tableLocale.current = locale;
    async function load() {
      if (!quiet) setLoadingTable(true);
      try {
        const [memberRows, gradeRows] = await Promise.all([
          structureApi.listMembers(groupId),
          gradesApi.list({ group_id: groupId, subject_id: subjectId, term_id: termId }),
        ]);
        if (cancelled) return;
        setTableError(false);
        setMembers(memberRows);
        setGrades(
          new Map(
            gradeRows
              .filter((g) => g.kind !== "class" || (g.lesson_id && g.held_on))
              .map((g) => [gradeKey(g), g]),
          ),
        );
      } catch {
        if (!cancelled) setTableError(true);
      } finally {
        if (!cancelled) setLoadingTable(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [haveLessons, groupId, subjectId, termId, reloadTick, locale]);

  const defaultTermId = (terms?.find((term) => term.week !== null) ?? terms?.[0])?.id;
  const ready = lessons !== null && terms !== null;
  useEffect(() => {
    if (!ready) return;
    const next: JournalSearch = {};
    if (groupId) next.group = groupId;
    if (subjectId) next.subject = subjectId;
    if (termId && termId !== defaultTermId) next.term = termId;
    if (focusDate && groupId && subjectId) next.date = focusDate;
    onSelectionChange?.(next);
  }, [ready, groupId, subjectId, termId, defaultTermId, focusDate, onSelectionChange]);

  useEffect(() => {
    if (!ready || !accountId || !groupId || !subjectId) return;
    writeLastJournal(accountId, {
      group: groupId,
      subject: subjectId,
      ...(termId && termId !== defaultTermId ? { term: termId } : {}),
    });
  }, [ready, accountId, groupId, subjectId, termId, defaultTermId]);

  const hasFocusDate = !!focusDate && columns.some((column) => column.heldOn === focusDate);
  useEffect(() => {
    if (!focusDate || !hasFocusDate || loadingTable || !members || focused.current) return;
    const target = focusTarget.current;
    if (!target) return;
    focused.current = true;
    const reduced = prefersReducedMotion();
    target.focus({ preventScroll: true });
    target.scrollIntoView({
      inline: "center",
      block: "nearest",
      behavior: reduced ? "auto" : "smooth",
    });
    if (!reduced && typeof target.animate === "function") {
      target.animate([{ outlineColor: "var(--color-signal)" }, { outlineColor: "transparent" }], {
        duration: HIGHLIGHT_MS,
        easing: "ease-out",
      });
    }
  }, [focusDate, hasFocusDate, loadingTable, members]);

  const handleSaved = useCallback(
    (grade: GradeOut) => {
      setGrades((prev) => {
        const next = new Map(prev);
        next.set(gradeKey(grade), grade);
        return next;
      });
      // One toast for a run of grades: each save replaces the text of the last one.
      const member = members?.find((candidate) => candidate.id === grade.student_id);
      toast(
        t("toast.gradeSaved", {
          points: grade.points,
          student: member ? displayName(member) : "",
          date:
            grade.kind === "class"
              ? journalDate(grade.held_on ?? "", locale)
              : t(`grades.milestones.${grade.kind}Full`),
        }),
        { key: "grade-saved" },
      );
    },
    [members, t, locale],
  );

  // The cell has focus when this runs (GradeCell makes sure): it gets it back on close.
  const openHistory = useCallback((gradeId: string) => {
    const active = document.activeElement;
    setHistory({ gradeId, returnTo: active instanceof HTMLElement ? active : null });
  }, []);

  // Back to loading at once: the press is answered, not left on the error until the reply.
  function retry() {
    setTermsError(false);
    setLessonsError(false);
    setTableError(false);
    setReloadTick((tick) => tick + 1);
  }

  const isAdmin = me?.kind === "user" && me.role === "university_admin";
  // Same rule as the server's milestone check: a teacher of any class of this subject here.
  const canEditMilestones =
    isAdmin || (me?.kind === "user" && matchingLessons.some((l) => l.teacher.id === me.id));

  const milestoneTargets = useMemo(
    () => new Map(MILESTONE_KINDS.map((kind) => [kind, { subjectId, termId, kind }] as const)),
    [subjectId, termId],
  );

  const rows: JournalRow[] = useMemo(() => {
    const short = shortNames(members ?? []);
    return (members ?? []).map((member) => ({
      id: member.id,
      name: short.get(member.id) ?? displayName(member),
      fullName: displayName(member),
    }));
  }, [members]);

  interface Cols {
    view: JournalColumn[];
    lessons: Map<string, LessonColumn & { dateLabel: string; canEdit: boolean }>;
  }

  const firstFocusColumn = columns.find((candidate) => candidate.heldOn === focusDate);
  const { view: viewColumns, lessons: lessonById }: Cols = (() => {
    const view: JournalColumn[] = [];
    const lessonMap: Cols["lessons"] = new Map();
    for (const column of columns) {
      const { lesson, heldOn } = column;
      const isTarget = column === firstFocusColumn;
      // Two classes on one date (a lecture and a lab) would give two cells the same
      // name for a screen reader; the class type tells them apart.
      const sameDay = columns.filter((c) => c.heldOn === heldOn).length > 1;
      const date = journalDate(heldOn, locale);
      const dateLabel = sameDay
        ? `${date}, ${t(`lessonType.${lesson.lesson_type}`).toLowerCase()}`
        : date;
      const id = `${lesson.id}:${heldOn}`;
      lessonMap.set(id, { ...column, dateLabel, canEdit: canEditLesson(lesson) });
      view.push({
        id,
        narrow: lesson.lesson_type === "lecture",
        header: (
          <span
            // The column a link points at: focus lands here and the ring fades out.
            ref={isTarget ? (element) => void (focusTarget.current = element) : undefined}
            tabIndex={isTarget ? -1 : undefined}
            title={t(`lessonType.${lesson.lesson_type}`)}
            className="inline-grid justify-items-end gap-[2px] rounded-sm outline-2 outline-offset-4 outline-transparent focus-visible:outline-signal"
          >
            <span className="text-body font-semibold text-ink tabular-nums">{date}</span>
            <span className="text-micro font-medium text-sub">
              {t(`grades.typeShort.${lesson.lesson_type}`)}
            </span>
          </span>
        ),
      });
    }
    MILESTONE_KINDS.forEach((kind, index) => {
      view.push({
        id: kind,
        milestone: true,
        groupStart: index === 0,
        header: (
          <span className="inline-grid justify-items-end gap-[2px]">
            <abbr
              title={t(`grades.milestones.${kind}Full`)}
              className="text-body font-semibold text-ink no-underline"
            >
              {t(`grades.milestones.${kind}`)}
            </abbr>
            <span className="text-micro font-medium text-sub">
              {index === 0 ? t("grades.milestones.group") : "\u00a0"}
            </span>
          </span>
        ),
      });
    });
    return { view, lessons: lessonMap };
  })();

  const renderCell = (
    row: JournalRow,
    rowIndex: number,
    column: JournalColumn,
    columnIndex: number,
  ) => {
    const position = `${rowIndex}:${columnIndex}`;
    if (column.milestone) {
      const kind = column.id as MilestoneKind;
      return (
        <GradeCell
          studentId={row.id}
          milestone={milestoneTargets.get(kind) ?? { subjectId, termId, kind }}
          dateLabel={t(`grades.milestones.${kind}Full`)}
          grade={grades.get(`${row.id}|${kind}`)}
          canEdit={canEditMilestones}
          alwaysAskReason={isAdmin}
          position={position}
          onSaved={handleSaved}
          onOpenHistory={openHistory}
        />
      );
    }
    const info = lessonById.get(column.id);
    if (!info) return null;
    return (
      <GradeCell
        studentId={row.id}
        lessonId={info.lesson.id}
        heldOn={info.heldOn}
        dateLabel={info.dateLabel}
        grade={grades.get(`${row.id}|${info.lesson.id}|${info.heldOn}`)}
        canEdit={info.canEdit}
        alwaysAskReason={isAdmin}
        quiet={column.narrow === true}
        position={position}
        onSaved={handleSaved}
        onOpenHistory={openHistory}
      />
    );
  };

  const historyGrade = useMemo(() => {
    if (!history) return undefined;
    for (const grade of grades.values()) if (grade.id === history.gradeId) return grade;
    return undefined;
  }, [history, grades]);
  const historyStudent = members?.find((member) => member.id === historyGrade?.student_id);
  const historyLabel = !historyGrade
    ? ""
    : historyGrade.kind === "class"
      ? journalDate(historyGrade.held_on ?? "", locale)
      : t(`grades.milestones.${historyGrade.kind}Full`);

  return (
    <>
      <PageHeader title={t("grades.title")} lede={t("grades.lede")} />

      {termsError ? (
        <Panel>
          <ErrorState onRetry={retry} />
        </Panel>
      ) : (
        <>
          <div className="mb-20 grid max-w-content gap-16 stack:grid-cols-3">
            <Select
              label={t("grades.groupLabel")}
              value={groupId}
              onChange={(event) => {
                setGroupId(event.target.value);
                setSubjectId("");
                setFocusDate(undefined);
              }}
              options={groups.map(([id, code]) => ({ value: id, label: code }))}
              disabled={!lessons}
            />
            <Select
              label={t("grades.subjectLabel")}
              value={subjectId}
              onChange={(event) => {
                setSubjectId(event.target.value);
                setFocusDate(undefined);
              }}
              options={subjects.map(([id, name]) => ({ value: id, label: name }))}
              disabled={!groupId}
            />
            {terms && terms.length > 1 ? (
              <Select
                label={t("grades.termLabel")}
                value={termId}
                onChange={(event) => {
                  setTermId(event.target.value);
                  setGroupId("");
                  setSubjectId("");
                  setFocusDate(undefined);
                }}
                options={terms.map((candidate) => ({ value: candidate.id, label: candidate.name }))}
                placeholder={false}
              />
            ) : null}
          </div>

          {lessonsError ? (
            <Panel>
              <ErrorState onRetry={retry} />
            </Panel>
          ) : !lessons ? (
            <JournalGridSkeleton />
          ) : !groupId || !subjectId ? (
            <Panel>
              <EmptyState title={t("grades.pickTitle")} text={t("grades.pickText")} />
            </Panel>
          ) : tableError ? (
            <Panel>
              <ErrorState onRetry={retry} />
            </Panel>
          ) : columns.length === 0 && !loadingTable ? (
            <Panel>
              <EmptyState title={t("grades.noLessonsTitle")} text={t("grades.noLessonsText")} />
            </Panel>
          ) : (
            <section className="mb-20 min-w-0 rounded-lg border border-line bg-surface">
              <JournalTable
                caption={t("grades.title")}
                columns={viewColumns}
                rows={rows}
                loading={loadingTable}
                cell={renderCell}
              />
            </section>
          )}
        </>
      )}

      {history ? (
        <GradeHistoryPanel
          gradeId={history.gradeId}
          studentName={historyStudent ? displayName(historyStudent) : ""}
          dateLabel={historyLabel}
          onClose={() => {
            const target = history.returnTo;
            setHistory(null);
            if (target?.isConnected) target.focus();
          }}
        />
      ) : null}
    </>
  );
}
