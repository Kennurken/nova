import type { GradeOut, LessonOut, MemberOut, TermOut } from "@nova/api-client";
import { useEffect, useMemo, useRef, useState } from "react";
import { gradesApi, structureApi } from "../../lib/authStore";
import { useLocale } from "../../lib/i18n";
import { prefersReducedMotion } from "../../lib/motion";
import { useAuth } from "../../lib/useAuth";
import { formatDayMonth, occurrencesOf, todayIso } from "../../lib/weeks";
import { DataTable, type Column } from "../../ui/DataTable";
import { PageHeader } from "../../ui/PageHeader";
import { Panel } from "../../ui/Panel";
import { Select } from "../../ui/Select";
import { EmptyState, ErrorState } from "../../ui/States";
import { GradeCell } from "./GradeCell";
import { GradeHistoryPanel } from "./GradeHistoryPanel";
import type { JournalSearch } from "./links";

interface LessonColumn {
  lesson: LessonOut;
  heldOn: string;
}

const HIGHLIGHT_MS = 1200;

export interface GradesJournalProps {
  /** Selection from the URL (`/grades?group=..`), read once on mount. Unknown ids are ignored. */
  initial?: JournalSearch;
  /** Called with the current selection whenever it settles, to write it back to the URL. */
  onSelectionChange?: (selection: JournalSearch) => void;
}

export function GradesJournal({ initial, onSelectionChange }: GradesJournalProps = {}) {
  const { t, locale } = useLocale();
  const [seed] = useState<JournalSearch>(initial ?? {});
  const { me } = useAuth();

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
  const [tableError, setTableError] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [history, setHistory] = useState<{
    gradeId: string;
    studentName: string;
    dateLabel: string;
  } | null>(null);

  const today = todayIso();

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const result = await structureApi.listTerms({ on: today });
        if (cancelled) return;
        setTermsError(false);
        setTerms(result);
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
  }, [today, reloadTick, seed.term]);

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
  }, [termId, reloadTick]);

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
    async function load() {
      setLoadingTable(true);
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
              .filter((g) => g.kind === "class" && g.lesson_id && g.held_on)
              .map((g) => [`${g.student_id}|${g.lesson_id}|${g.held_on}`, g]),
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
  }, [haveLessons, groupId, subjectId, termId, reloadTick]);

  const defaultTermId = (terms?.find((term) => term.week !== null) ?? terms?.[0])?.id;
  const ready = lessons !== null && terms !== null;
  useEffect(() => {
    if (!ready || !onSelectionChange) return;
    const next: JournalSearch = {};
    if (groupId) next.group = groupId;
    if (subjectId) next.subject = subjectId;
    if (termId && termId !== defaultTermId) next.term = termId;
    if (focusDate && groupId && subjectId) next.date = focusDate;
    onSelectionChange(next);
  }, [ready, groupId, subjectId, termId, defaultTermId, focusDate, onSelectionChange]);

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

  function handleSaved(grade: GradeOut) {
    setGrades((prev) => {
      const next = new Map(prev);
      next.set(`${grade.student_id}|${grade.lesson_id}|${grade.held_on}`, grade);
      return next;
    });
  }

  function retry() {
    setReloadTick((tick) => tick + 1);
  }

  const tableColumns: Column<MemberOut>[] = [
    {
      id: "student",
      header: t("grades.studentColumn"),
      cell: (row) => row.full_name ?? row.login ?? "—",
    },
    ...columns.map((column): Column<MemberOut> => {
      const { lesson, heldOn } = column;
      const isTarget = column === columns.find((candidate) => candidate.heldOn === focusDate);
      // Two classes on one date (a lecture and a lab) would give two cells the same
      // name for a screen reader; the class type tells them apart.
      const sameDay = columns.filter((c) => c.heldOn === heldOn).length > 1;
      const dateLabel = sameDay
        ? `${formatDayMonth(heldOn, locale)}, ${t(`lessonType.${lesson.lesson_type}`).toLowerCase()}`
        : formatDayMonth(heldOn, locale);
      const canEdit = canEditLesson(lesson);
      return {
        id: `${lesson.id}:${heldOn}`,
        header: (
          <span
            // The column a link points at: focus lands here and the ring fades out.
            ref={isTarget ? (element) => void (focusTarget.current = element) : undefined}
            tabIndex={isTarget ? -1 : undefined}
            className="inline-block rounded-sm outline-2 outline-offset-4 outline-transparent focus-visible:outline-signal"
          >
            {formatDayMonth(heldOn, locale)}
            <br />
            <span className="font-normal text-sub">{t(`lessonType.${lesson.lesson_type}`)}</span>
          </span>
        ),
        numeric: true,
        cell: (row) => (
          <GradeCell
            studentId={row.id}
            lessonId={lesson.id}
            heldOn={heldOn}
            dateLabel={dateLabel}
            grade={grades.get(`${row.id}|${lesson.id}|${heldOn}`)}
            canEdit={canEdit}
            alwaysAskReason={me?.kind === "user" && me.role === "university_admin"}
            onSaved={handleSaved}
            onOpenHistory={(gradeId) =>
              setHistory({ gradeId, studentName: row.full_name ?? row.login ?? "—", dateLabel })
            }
          />
        ),
      };
    }),
  ];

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
            <Panel className="mb-20">
              <DataTable
                caption={t("grades.title")}
                columns={tableColumns}
                rows={members ?? []}
                rowKey={(row) => row.id}
                loading={loadingTable}
                empty={{ title: t("grades.noLessonsTitle") }}
              />
            </Panel>
          )}
        </>
      )}

      {history ? (
        <GradeHistoryPanel
          gradeId={history.gradeId}
          studentName={history.studentName}
          dateLabel={history.dateLabel}
          onClose={() => setHistory(null)}
        />
      ) : null}
    </>
  );
}
