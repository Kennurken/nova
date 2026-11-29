import type { GradeOut, LessonOut, MemberOut, TermOut } from "@zofu/api-client";
import type { UniversityRole } from "@zofu/types";
import { useEffect, useMemo, useState } from "react";
import { gradesApi, structureApi } from "../../lib/authStore";
import { useLocale } from "../../lib/i18n";
import { useAuth } from "../../lib/useAuth";
import { formatDayMonth, occurrencesOf, todayIso } from "../../lib/weeks";
import { DataTable, type Column } from "../../ui/DataTable";
import { PageHeader } from "../../ui/PageHeader";
import { Panel } from "../../ui/Panel";
import { Select } from "../../ui/Select";
import { EmptyState } from "../../ui/States";
import { GradeCell } from "./GradeCell";
import { GradeHistoryPanel } from "./GradeHistoryPanel";

/** `services/api/app/auth/permissions.py`: who may write a grade at all. */
const CAN_WRITE_GRADES: ReadonlySet<UniversityRole> = new Set([
  "teacher",
  "curator",
  "dean_office",
  "university_admin",
]);

interface LessonColumn {
  lessonId: string;
  heldOn: string;
}

export function GradesJournal() {
  const { t, locale } = useLocale();
  const { me } = useAuth();
  const canEdit =
    me !== null && me.kind === "user" && CAN_WRITE_GRADES.has(me.role as UniversityRole);

  const [terms, setTerms] = useState<TermOut[] | null>(null);
  const [termId, setTermId] = useState<string>("");
  const [lessons, setLessons] = useState<LessonOut[] | null>(null);
  const [groupId, setGroupId] = useState<string>("");
  const [subjectId, setSubjectId] = useState<string>("");
  const [members, setMembers] = useState<MemberOut[] | null>(null);
  const [grades, setGrades] = useState<Map<string, GradeOut>>(new Map());
  const [loadingTable, setLoadingTable] = useState(false);
  const [history, setHistory] = useState<{
    gradeId: string;
    studentName: string;
    dateLabel: string;
  } | null>(null);

  const today = todayIso();

  useEffect(() => {
    structureApi.listTerms({ on: today }).then((result) => {
      setTerms(result);
      const current = result.find((term) => term.week !== null) ?? result[0];
      if (current) setTermId(current.id);
    });
  }, [today]);

  useEffect(() => {
    if (!termId) return;
    let cancelled = false;
    structureApi.listLessons({ term_id: termId }).then((result) => {
      if (!cancelled) setLessons(result);
    });
    return () => {
      cancelled = true;
    };
  }, [termId]);

  const groups = useMemo(() => {
    const byId = new Map<string, string>();
    for (const lesson of lessons ?? []) byId.set(lesson.group.id, lesson.group.code);
    return [...byId.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [lessons]);

  const subjects = useMemo(() => {
    const byId = new Map<string, string>();
    for (const lesson of lessons ?? []) {
      if (groupId && lesson.group.id !== groupId) continue;
      byId.set(lesson.subject.id, lesson.subject.name);
    }
    return [...byId.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [lessons, groupId]);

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
        if (heldOn <= today) result.push({ lessonId: lesson.id, heldOn });
      }
    }
    return result.sort((a, b) =>
      a.heldOn === b.heldOn
        ? a.lessonId.localeCompare(b.lessonId)
        : a.heldOn.localeCompare(b.heldOn),
    );
  }, [term, matchingLessons, today]);

  useEffect(() => {
    if (!groupId || !subjectId || !termId) return;
    let cancelled = false;
    async function load() {
      setLoadingTable(true);
      try {
        const [memberRows, gradeRows] = await Promise.all([
          structureApi.listMembers(groupId),
          gradesApi.list({ group_id: groupId, subject_id: subjectId, term_id: termId }),
        ]);
        if (cancelled) return;
        setMembers(memberRows);
        setGrades(
          new Map(
            gradeRows
              .filter((g) => g.kind === "class" && g.lesson_id && g.held_on)
              .map((g) => [`${g.student_id}|${g.lesson_id}|${g.held_on}`, g]),
          ),
        );
      } finally {
        if (!cancelled) setLoadingTable(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [groupId, subjectId, termId]);

  function handleSaved(grade: GradeOut) {
    setGrades((prev) => {
      const next = new Map(prev);
      next.set(`${grade.student_id}|${grade.lesson_id}|${grade.held_on}`, grade);
      return next;
    });
  }

  const tableColumns: Column<MemberOut>[] = [
    {
      id: "student",
      header: t("grades.studentColumn"),
      cell: (row) => row.full_name ?? row.login ?? "—",
    },
    ...columns.map((column): Column<MemberOut> => {
      const dateLabel = formatDayMonth(column.heldOn, locale);
      return {
        id: `${column.lessonId}:${column.heldOn}`,
        header: dateLabel,
        numeric: true,
        cell: (row) => (
          <GradeCell
            studentId={row.id}
            lessonId={column.lessonId}
            heldOn={column.heldOn}
            dateLabel={dateLabel}
            grade={grades.get(`${row.id}|${column.lessonId}|${column.heldOn}`)}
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
      <div className="mb-20 grid max-w-content gap-16 stack:grid-cols-3">
        <Select
          label={t("grades.groupLabel")}
          value={groupId}
          onChange={(event) => {
            setGroupId(event.target.value);
            setSubjectId("");
          }}
          options={groups.map(([id, code]) => ({ value: id, label: code }))}
          disabled={!lessons}
        />
        <Select
          label={t("grades.subjectLabel")}
          value={subjectId}
          onChange={(event) => setSubjectId(event.target.value)}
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
            }}
            options={terms.map((candidate) => ({ value: candidate.id, label: candidate.name }))}
            placeholder={false}
          />
        ) : null}
      </div>

      {!groupId || !subjectId ? (
        <Panel>
          <EmptyState title={t("grades.pickTitle")} text={t("grades.pickText")} />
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
