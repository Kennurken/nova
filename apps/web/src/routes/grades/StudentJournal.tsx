import type { GradeOut, LessonOut, MilestoneKind, TermOut } from "@nova/api-client";
import { useCallback, useMemo, useState } from "react";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { formatDayMonth } from "../../lib/weeks";
import { ChevronDownIcon } from "../../ui/icons";
import { PageHeader } from "../../ui/PageHeader";
import { TableSkeleton } from "../../ui/PageSkeletons";
import { Panel } from "../../ui/Panel";
import { Select } from "../../ui/Select";
import { EmptyState, ErrorState } from "../../ui/States";
import { currentTerm } from "../home/HomeHero";
import { useHomeLoad, useToday } from "../home/useHomeLoad";
import { LOW_POINTS } from "./GradeCell";
import { GradeHistoryPanel } from "./GradeHistoryPanel";
import {
  mean,
  recentChange,
  subjectRecords,
  weeklyAverages,
  type SubjectRecord,
} from "./gradeStats";
import type { JournalSearch } from "./links";
import { Sparkline, TrendChart } from "./TrendChart";

const MILESTONES: readonly MilestoneKind[] = ["midterm1", "midterm2", "exam"];

type OpenHistory = (grade: GradeOut, label: string) => void;

function Points({ value }: { value: number }) {
  const { t } = useLocale();
  return value < LOW_POINTS ? (
    <span className="text-busy">
      {value}
      <span className="sr-only">, {t("grades.lowScore")}</span>
    </span>
  ) : (
    <>{value}</>
  );
}

/** One grade: the points, what they were for, and the audit trail one press away. */
function GradeButton({
  grade,
  caption,
  label,
  onOpen,
}: {
  grade: GradeOut;
  caption: string;
  label: string;
  onOpen: OpenHistory;
}) {
  const { t } = useLocale();
  return (
    <button
      type="button"
      title={t("grades.history.open")}
      aria-label={t("grades.mine.gradeLabel", { what: label, points: grade.points })}
      onClick={() => onOpen(grade, label)}
      className="grid min-h-tap min-w-[4rem] content-center justify-items-center rounded-sm border border-line bg-surface px-8 py-4 transition-colors duration-state hover:border-line-strong hover:bg-paper"
    >
      <span className="font-bold text-ink tabular-nums">
        <Points value={grade.points} />
      </span>
      <span className="text-micro text-sub">{caption}</span>
    </button>
  );
}

function SubjectRow({
  record,
  term,
  lessonTypes,
  open,
  onOpenHistory,
}: {
  record: SubjectRecord;
  term: TermOut;
  lessonTypes: ReadonlyMap<string, LessonOut["lesson_type"]>;
  open: boolean;
  onOpenHistory: OpenHistory;
}) {
  const { t, locale } = useLocale();
  const weekly = useMemo(() => weeklyAverages(record.classes, term), [record, term]);
  const average =
    record.average?.toLocaleString(locale, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }) ?? "—";
  const low = record.average !== null && record.average < LOW_POINTS;
  return (
    <details open={open} className="group/subject border-b border-line last:border-0">
      <summary
        className={cx(
          "grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-16 px-16 py-12 transition-colors duration-state hover:bg-paper [&::-webkit-details-marker]:hidden",
          "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-signal",
          "stack:grid-cols-[minmax(0,1fr)_6rem_11rem_4rem_auto]",
        )}
      >
        <span className="grid min-w-0 gap-2">
          <span className="font-semibold text-ink [overflow-wrap:anywhere]">{record.name}</span>
          <span className="text-small text-sub [overflow-wrap:anywhere]">
            {record.teachers.join(", ")}
          </span>
        </span>
        <Sparkline points={weekly} className="hidden h-[28px] stack:block" />
        <span className="hidden justify-end gap-12 text-small text-sub tabular-nums stack:flex">
          {MILESTONES.map((kind) => {
            const grade = record.milestones[kind];
            return grade ? (
              <span key={kind}>
                {t(`grades.milestones.${kind}`)}{" "}
                <span className="font-semibold text-ink">
                  <Points value={grade.points} />
                </span>
              </span>
            ) : null;
          })}
        </span>
        <span
          className={cx(
            "text-right text-lead font-bold tabular-nums",
            low ? "text-busy" : "text-ink",
          )}
        >
          <span className="sr-only">{t("homeStudent.average")}: </span>
          {average}
          {low ? <span className="sr-only">, {t("grades.lowScore")}</span> : null}
        </span>
        <ChevronDownIcon
          aria-hidden="true"
          className="text-sub transition-transform duration-state group-open/subject:rotate-180"
        />
      </summary>
      <div className="px-16 pt-12 pb-16">
        {record.average === null ? (
          <p className="text-small text-sub">{t("grades.mine.noGrades")}</p>
        ) : (
          <ul aria-label={record.name} className="flex flex-wrap gap-8">
            {MILESTONES.map((kind) => {
              const grade = record.milestones[kind];
              return grade ? (
                <li key={kind}>
                  <GradeButton
                    grade={grade}
                    caption={t(`grades.milestones.${kind}`)}
                    label={t(`grades.milestones.${kind}Full`)}
                    onOpen={onOpenHistory}
                  />
                </li>
              ) : null;
            })}
            {record.classes.map((grade) => {
              const date = formatDayMonth(grade.held_on ?? "", locale);
              const type = lessonTypes.get(grade.lesson_id ?? "");
              return (
                <li key={grade.id}>
                  <GradeButton
                    grade={grade}
                    caption={date}
                    label={type ? `${date}, ${t(`lessonType.${type}`).toLowerCase()}` : date}
                    onOpen={onOpenHistory}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </details>
  );
}

export interface StudentJournalProps {
  /** Term and the subject to open, from the URL; unknown ids are ignored. */
  initial?: JournalSearch;
  onTermChange?: (termId: string | undefined) => void;
}

/**
 * The journal as its owner sees it (DF4): only their subjects and grades (the API gives a
 * student nothing else), the term's average, how it moves week by week, and every grade
 * with its history. The staff's grid is `GradesJournal`.
 */
export function StudentJournal({ initial = {}, onTermChange }: StudentJournalProps) {
  const { t, locale } = useLocale();
  const today = useToday();
  const [termChoice, setTermChoice] = useState(initial.term);
  const [history, setHistory] = useState<{
    grade: GradeOut;
    label: string;
    returnTo: Element | null;
  } | null>(null);

  const load = useHomeLoad(
    async (api) => {
      const terms = await api.structure.listTerms({ on: today.iso });
      const term = terms.find((candidate) => candidate.id === termChoice) ?? currentTerm(terms);
      if (!term) return { terms, term: undefined, grades: [], lessons: [], subjects: [] };
      const [grades, lessons, subjects] = await Promise.all([
        api.grades.list({ term_id: term.id }),
        api.structure.listLessons({ term_id: term.id }),
        api.structure.listSubjects(),
      ]);
      return { terms, term, grades, lessons, subjects };
    },
    [today.iso, termChoice],
  );
  const data = load.data;
  const view = useMemo(() => {
    if (!data?.term) return null;
    return {
      term: data.term,
      count: data.grades.length,
      average: mean(data.grades.map((grade) => grade.points)),
      weekly: weeklyAverages(data.grades, data.term),
      change: recentChange(data.grades),
      records: subjectRecords(data.grades, data.lessons, data.subjects, locale),
      lessonTypes: new Map(data.lessons.map((lesson) => [lesson.id, lesson.lesson_type])),
    };
  }, [data, locale]);

  const openHistory = useCallback<OpenHistory>((grade, label) => {
    setHistory({ grade, label, returnTo: document.activeElement });
  }, []);
  const number = (value: number) =>
    value.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  // The picker stays in place while another term loads under it.
  const [terms, setTerms] = useState<TermOut[]>([]);
  if (data && data.terms !== terms) setTerms(data.terms);

  let body;
  if (load.state === "error") {
    body = (
      <Panel>
        <ErrorState onRetry={load.retry} />
      </Panel>
    );
  } else if (!data) {
    body = <TableSkeleton columns={4} />;
  } else if (!view || view.records.length === 0) {
    body = (
      <Panel>
        <EmptyState title={t("grades.mine.emptyTitle")} text={t("grades.mine.emptyText")} />
      </Panel>
    );
  } else {
    const { average, change, records } = view;
    const delta = change ? Math.round((change.recent - change.before) * 10) / 10 : 0;
    body = (
      <div className="grid max-w-content gap-24">
        {average === null ? null : (
          <section
            aria-label={t("grades.mine.summaryLabel")}
            className="grid gap-x-48 gap-y-20 rounded-lg border border-line bg-surface p-16 stack:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] stack:p-20"
          >
            <div className="grid content-start gap-8">
              <p className="text-small text-sub">{t("homeStudent.average")}</p>
              <p className="text-display leading-none tabular-nums">{number(average)}</p>
              <p className="text-small text-sub">{t("grades.mine.count", { count: view.count })}</p>
              {change ? (
                <p className="text-small text-ink">
                  {t(
                    delta > 0
                      ? "grades.mine.changeUp"
                      : delta < 0
                        ? "grades.mine.changeDown"
                        : "grades.mine.changeNone",
                    { recent: number(change.recent), delta: number(Math.abs(delta)) },
                  )}
                </p>
              ) : null}
            </div>
            <TrendChart points={view.weekly} />
          </section>
        )}
        <Panel title={t("grades.mine.subjects")}>
          {records.map((record) => (
            <SubjectRow
              key={`${view.term.id}:${record.id}`}
              record={record}
              term={view.term}
              lessonTypes={view.lessonTypes}
              open={record.id === initial.subject}
              onOpenHistory={openHistory}
            />
          ))}
        </Panel>
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title={t("grades.title")}
        lede={t("grades.mine.lede")}
        actions={
          terms.length > 1 ? (
            <Select
              label={t("grades.termLabel")}
              value={termChoice ?? currentTerm(terms)?.id ?? ""}
              onChange={(event) => {
                const next = event.target.value;
                setTermChoice(next);
                onTermChange?.(next === currentTerm(terms)?.id ? undefined : next);
              }}
              options={terms.map((term) => ({ value: term.id, label: term.name }))}
              placeholder={false}
            />
          ) : undefined
        }
      />
      {body}
      {history ? (
        <GradeHistoryPanel
          gradeId={history.grade.id}
          studentName={data?.subjects.find((s) => s.id === history.grade.subject_id)?.name ?? ""}
          dateLabel={history.label}
          onClose={() => {
            const target = history.returnTo;
            setHistory(null);
            if (target instanceof HTMLElement && target.isConnected) target.focus();
          }}
        />
      ) : null}
    </>
  );
}
