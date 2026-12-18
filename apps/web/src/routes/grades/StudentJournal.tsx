import {
  finalScore,
  letterFor,
  type GradeOut,
  type GradeScale,
  type LessonOut,
  type MilestoneKind,
  type SubjectForecast,
  type TermOut,
} from "@nova/api-client";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { isDemo } from "../../lib/authStore";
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
import { homeApi, useHomeLoad, useToday } from "../home/useHomeLoad";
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
  live,
}: {
  grade: GradeOut;
  caption: string;
  label: string;
  onOpen: OpenHistory;
  /** DF15: this grade just arrived live, still fading from its highlight. */
  live?: boolean;
}) {
  const { t } = useLocale();
  return (
    <button
      type="button"
      title={t("grades.history.open")}
      aria-label={t("grades.mine.gradeLabel", { what: label, points: grade.points })}
      onClick={() => onOpen(grade, label)}
      className={cx(
        "grid min-h-tap min-w-[4rem] content-center justify-items-center rounded-sm border px-8 py-4 transition-colors duration-state hover:border-line-strong hover:bg-paper",
        live ? "border-signal bg-signal-tint" : "border-line bg-surface",
      )}
    >
      <span className="font-bold text-ink tabular-nums">
        <Points value={grade.points} />
      </span>
      <span className="text-micro text-sub">{caption}</span>
    </button>
  );
}

/**
 * The exam slider (DF9): once the admission is known and the exam is not graded yet, the
 * student drags it between the pass mark and 100 and sees the final score and letter move
 * with it, counted live with the same pure functions the API ships (`finalScore`,
 * `letterFor`). The "what each letter needs" list does not move with the slider: it is
 * the API's own `needed`, the lowest exam score for each letter at the known admission.
 */
function ForecastPanel({
  forecast,
  admission,
  scale,
}: {
  forecast: SubjectForecast;
  /** `forecast.admission`, narrowed to non-null by the caller. */
  admission: number;
  scale: GradeScale;
}) {
  const { t, locale } = useLocale();
  const sliderId = useId();
  const [exam, setExam] = useState(scale.pass_mark);
  const score = finalScore(scale, admission, exam);
  const letter = letterFor(scale, admission, exam);
  const number = (value: number) =>
    value.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return (
    <div className="grid gap-12 rounded-md border border-line bg-paper p-12">
      <p className="text-small font-semibold text-ink">{t("grades.mine.forecast.title")}</p>
      <div className="grid gap-4">
        <div className="flex items-center justify-between gap-12">
          <label htmlFor={sliderId} className="text-small text-sub">
            {t("grades.mine.forecast.examLabel")}
          </label>
          <span className="text-body font-bold tabular-nums">{exam}</span>
        </div>
        <input
          id={sliderId}
          type="range"
          min={scale.pass_mark}
          max={100}
          value={exam}
          onChange={(event) => setExam(Number(event.target.value))}
          aria-valuetext={t("grades.mine.forecast.examValue", { exam })}
          className="h-24 w-full cursor-pointer accent-signal"
        />
      </div>
      <p aria-live="polite" className="text-lead font-bold tabular-nums text-ink">
        {t("grades.mine.forecast.result", { score: number(score), letter })}
      </p>
      {forecast.needed.length > 0 ? (
        <div className="grid gap-4">
          <p className="text-small text-sub">{t("grades.mine.forecast.needTitle")}</p>
          <ul className="flex flex-wrap gap-8">
            {forecast.needed.map((need) => (
              <li
                key={need.letter}
                className="rounded-sm border border-line bg-surface px-8 py-4 text-small tabular-nums"
              >
                {need.exam === null
                  ? t("grades.mine.forecast.outOfReach", { letter: need.letter })
                  : t("grades.mine.forecast.needExam", { letter: need.letter, exam: need.exam })}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/** Once the exam is graded (DF9): the admission, the final score and the letter — fixed, nothing to move. */
function FinalResultPanel({ forecast }: { forecast: SubjectForecast }) {
  const { t, locale } = useLocale();
  const number = (value: number) =>
    value.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return (
    <div className="grid gap-8 rounded-md border border-line bg-paper p-12">
      <p className="text-small font-semibold text-ink">{t("grades.mine.result.title")}</p>
      {forecast.admission !== null ? (
        <p className="text-small text-sub">
          {t("grades.mine.result.admission", { admission: number(forecast.admission) })}
        </p>
      ) : null}
      {forecast.final !== null && forecast.letter !== null ? (
        <p className="text-lead font-bold tabular-nums text-ink">
          {t("grades.mine.forecast.result", {
            score: number(forecast.final),
            letter: forecast.letter,
          })}
        </p>
      ) : null}
    </div>
  );
}

function SubjectRow({
  record,
  term,
  lessonTypes,
  forecast,
  scale,
  open,
  highlightId,
  onOpenHistory,
}: {
  record: SubjectRecord;
  term: TermOut;
  lessonTypes: ReadonlyMap<string, LessonOut["lesson_type"]>;
  /** This subject's forecast (DF9); undefined without admission yet or past the exam. */
  forecast?: SubjectForecast | undefined;
  scale?: GradeScale | undefined;
  open: boolean;
  /** DF15: the grade that just arrived live, if it's one of this subject's. */
  highlightId: string | null;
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
  const hasHighlight =
    highlightId !== null &&
    (record.classes.some((grade) => grade.id === highlightId) ||
      Object.values(record.milestones).some((grade) => grade?.id === highlightId));
  // A live grade opens the row once; the row never closes itself afterwards (the `open`
  // prop stays whatever it already was), so the student reading it isn't shut out when
  // the highlight fades 5 s later.
  const detailsRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (hasHighlight && detailsRef.current) detailsRef.current.open = true;
  }, [hasHighlight]);
  return (
    <details
      ref={detailsRef}
      open={open}
      className="group/subject border-b border-line last:border-0"
    >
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
                    live={grade.id === highlightId}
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
                    live={grade.id === highlightId}
                  />
                </li>
              );
            })}
          </ul>
        )}
        {forecast && forecast.exam !== null ? (
          <div className="mt-12">
            <FinalResultPanel forecast={forecast} />
          </div>
        ) : forecast && scale && forecast.admission !== null ? (
          <div className="mt-12">
            <ForecastPanel forecast={forecast} admission={forecast.admission} scale={scale} />
          </div>
        ) : null}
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
      if (!term) {
        return { terms, term: undefined, grades: [], lessons: [], subjects: [], forecast: null };
      }
      const [grades, lessons, subjects, forecast] = await Promise.all([
        api.grades.list({ term_id: term.id }),
        api.structure.listLessons({ term_id: term.id }),
        api.structure.listSubjects(),
        api.forecast.mine(term.id),
      ]);
      return { terms, term, grades, lessons, subjects, forecast };
    },
    [today.iso, termChoice],
  );
  const data = load.data;

  // DF15: grades saved while the journal is open arrive over `grades.live` and are laid
  // over the loaded list, without refetching or a skeleton. They reset with a fresh load
  // (a term switch): a stream event belongs to the data snapshot it arrived during.
  const [liveData, setLiveData] = useState(data);
  const [liveGrades, setLiveGrades] = useState<ReadonlyMap<string, GradeOut>>(new Map());
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  if (data !== liveData) {
    setLiveData(data);
    setLiveGrades(new Map());
    setHighlightId(null);
  }

  // The effect below only restarts on a term change; `t` and `data.subjects` are kept
  // here so the callback always reads the current language and subject list, not the
  // ones captured when the stream was opened.
  const latest = useRef({ t, subjects: data?.subjects });
  useEffect(() => {
    latest.current = { t, subjects: data?.subjects };
  });

  useEffect(() => {
    const termId = data?.term?.id;
    if (isDemo || !termId) return;
    const controller = new AbortController();
    void homeApi.grades.live(
      (grade) => {
        if (grade.term_id !== termId) return;
        setLiveGrades((prev) => new Map(prev).set(grade.id, grade));
        setHighlightId(grade.id);
        const { t: announce, subjects } = latest.current;
        const subject = subjects?.find((s) => s.id === grade.subject_id)?.name ?? "";
        setAnnouncement(
          announce("grades.mine.live.announcement", { subject, points: grade.points }),
        );
      },
      { signal: controller.signal },
    );
    return () => controller.abort();
  }, [data?.term?.id]);

  // The highlight fades on its own; a grade updated twice in a row just restarts the clock.
  useEffect(() => {
    if (!highlightId) return;
    const timer = setTimeout(() => setHighlightId(null), 5000);
    return () => clearTimeout(timer);
  }, [highlightId]);

  const effectiveGrades = useMemo(() => {
    if (!data || liveGrades.size === 0) return data?.grades ?? [];
    const merged = data.grades.map((grade) => liveGrades.get(grade.id) ?? grade);
    const knownIds = new Set(data.grades.map((grade) => grade.id));
    const added = [...liveGrades.values()].filter((grade) => !knownIds.has(grade.id));
    return added.length > 0 ? [...merged, ...added] : merged;
  }, [data, liveGrades]);

  const view = useMemo(() => {
    if (!data?.term) return null;
    const forecasts = new Map(
      (data.forecast?.subjects ?? []).map((subject) => [subject.subject_id, subject]),
    );
    return {
      term: data.term,
      count: effectiveGrades.length,
      average: mean(effectiveGrades.map((grade) => grade.points)),
      weekly: weeklyAverages(effectiveGrades, data.term),
      change: recentChange(effectiveGrades),
      records: subjectRecords(effectiveGrades, data.lessons, data.subjects, locale),
      lessonTypes: new Map(data.lessons.map((lesson) => [lesson.id, lesson.lesson_type])),
      forecasts,
      scale: data.forecast?.scale,
    };
  }, [data, effectiveGrades, locale]);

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
              forecast={view.forecasts.get(record.id)}
              scale={view.scale}
              open={record.id === initial.subject}
              highlightId={highlightId}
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
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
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
