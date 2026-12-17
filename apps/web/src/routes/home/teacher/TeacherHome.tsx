import type { GradeOut, LessonOut, TermOut } from "@nova/api-client";
import { Link } from "@tanstack/react-router";
import { journalSearch } from "../../grades/links";
import { useEffect, useLayoutEffect, useRef } from "react";
import { cx } from "../../../lib/cx";
import { useLocale, type Translate } from "../../../lib/i18n";
import { animate, prefersReducedMotion } from "../../../lib/motion";
import { floorOf, lessonsOn, minutesOf } from "../../../lib/roomStatus";
import { useAuth } from "../../../lib/useAuth";
import { formatDayMonth } from "../../../lib/weeks";
import { buttonClass } from "../../../ui/Button";
import { RoomPlate } from "../../../ui/RoomPlate";
import { Skeleton } from "../../../ui/States";
import { CountUp } from "../CountUp";
import { useHomeEntrance } from "../entrance";
import { BestStudentsBlock } from "../BestStudentsBlock";
import { HomeBlock, HomeGrid } from "../HomeBlock";
import { currentTerm } from "../HomeHero";
import { useHomeLoad, useToday, type HomeApi } from "../useHomeLoad";
import { StaggerList } from "./StaggerList";
import {
  findNextLesson,
  gapOf,
  lessonsThisWeek,
  pairsOf,
  type Gap,
  type NextLesson,
} from "./teacherData";

/** The rows shown in the gaps list; the count says how many journals have gaps in all. */
const GAP_ROWS = 6;

interface Schedule {
  term: TermOut;
  lessons: LessonOut[];
}

/** The running term and this teacher's lessons of it, or `null` when there is no term. */
async function loadSchedule(api: HomeApi, teacherId: string, today: string) {
  const terms = await api.structure.listTerms({ on: today });
  const term = currentTerm(terms);
  if (!term) return null;
  const lessons = await api.structure.listLessons({ term_id: term.id, teacher_id: teacherId });
  return { term, lessons } satisfies Schedule;
}

function timeLabel(t: Translate, minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return t("homeTeacher.minutes", { m });
  return m === 0 ? t("homeTeacher.hours", { h }) : t("homeTeacher.hoursMinutes", { h, m });
}

/** A signal dot that breathes (opacity, 2 s). Still under reduced motion. */
function NowDot({ className }: { className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node || prefersReducedMotion() || typeof node.animate !== "function") return;
    const run = node.animate([{ opacity: 1 }, { opacity: 0.35 }, { opacity: 1 }], {
      duration: 2000,
      iterations: Infinity,
      easing: "ease-in-out",
    });
    return () => run.cancel();
  }, []);
  return (
    <span
      ref={ref}
      aria-hidden="true"
      className={cx("inline-block size-8 shrink-0 rounded-full bg-signal", className)}
    />
  );
}

/** The plate switches on: it fades in and settles from 0.96 once, after the block has risen. */
function SwitchOnPlate({ lesson }: { lesson: LessonOut }) {
  const { t } = useLocale();
  const entrance = useHomeEntrance();
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!entrance || !ref.current) return;
    const run = animate(
      ref.current,
      [
        { opacity: 0, scale: "0.96" },
        { opacity: 1, scale: "1" },
      ],
      { duration: "enter", delay: 220 },
    );
    return () => run?.cancel();
  }, [entrance]);
  if (!lesson.room) return null;
  return (
    <span ref={ref} className="inline-flex shrink-0">
      <RoomPlate
        number={lesson.room.name}
        size="xl"
        caption={t("room.floor", { floor: floorOf(lesson.room.name) })}
      />
    </span>
  );
}

function NextLessonSkeleton() {
  return (
    <div className="flex flex-wrap items-center gap-16">
      <Skeleton className="h-[112px] w-[132px]" />
      <div className="grid min-w-[12rem] flex-1 gap-8">
        <Skeleton className="h-16 w-1/2" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-16 w-2/3" />
      </div>
    </div>
  );
}

function NextLessonBody({ next }: { next: NextLesson }) {
  const { t, locale } = useLocale();
  const { lesson } = next;
  const when =
    next.daysAhead === 0
      ? next.current
        ? t("homeTeacher.next.now", { time: timeLabel(t, next.minutes) })
        : t("homeTeacher.next.in", { time: timeLabel(t, next.minutes) })
      : next.daysAhead === 1
        ? t("homeTeacher.next.tomorrow")
        : new Date(`${next.date}T00:00:00`).toLocaleDateString(locale, {
            weekday: "long",
            day: "numeric",
            month: "long",
          });
  return (
    <div className="grid gap-16">
      <div className="flex flex-wrap items-center gap-x-20 gap-y-12">
        <SwitchOnPlate lesson={lesson} />
        <div className="grid min-w-[12rem] flex-1 gap-4">
          <p className="text-lead font-semibold text-on-grad first-letter:uppercase">
            <span aria-live={next.daysAhead === 0 ? "polite" : undefined}>{when}</span>
          </p>
          <p className="text-body tabular-nums text-on-grad-sub">
            {lesson.starts_at}–{lesson.ends_at}
          </p>
          <p className="text-headline break-words text-pretty text-on-grad">
            {lesson.subject.name}
          </p>
          <p className="text-body text-on-grad-sub">
            {lesson.group.code}, {t(`lessonType.${lesson.lesson_type}`).toLowerCase()}
            {lesson.room ? `, ${lesson.room.building_name}` : ""}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-12">
        <Link
          to="/grades"
          search={journalSearch({
            group: lesson.group.id,
            subject: lesson.subject.id,
            term: lesson.term.id,
            // A later day has no column yet: open the journal itself then.
            date: next.daysAhead === 0 ? next.date : undefined,
          })}
          className={buttonClass(
            "secondary",
            "font-bold hover:shadow-glow focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white",
          )}
        >
          {t("homeTeacher.next.openJournal")}
        </Link>
        {lesson.room ? (
          <Link
            to="/map"
            search={{ room: lesson.room.id }}
            className={buttonClass(
              "quiet",
              "text-on-grad! inset-ring inset-ring-white/70 hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white",
            )}
          >
            {t("homeTeacher.next.showOnMap")}
          </Link>
        ) : null}
      </div>
    </div>
  );
}

function NextLessonBlock({ teacherId }: { teacherId: string }) {
  const { t } = useLocale();
  const today = useToday();
  const load = useHomeLoad(
    (api) => loadSchedule(api, teacherId, today.iso),
    [teacherId, today.iso],
  );
  const next = load.data
    ? findNextLesson(load.data.lessons, load.data.term, today.iso, today.nowMinutes)
    : null;
  return (
    <HomeBlock
      index={0}
      tone="hero"
      title={t("homeTeacher.next.title")}
      state={load.state === "ready" && !next ? "empty" : load.state}
      onRetry={load.retry}
      skeleton={<NextLessonSkeleton />}
      empty={{
        title: t("homeTeacher.next.emptyTitle"),
        text: t("homeTeacher.next.emptyText"),
        action: (
          <Link to="/schedule" className={buttonClass("secondary")}>
            {t("homeTeacher.openSchedule")}
          </Link>
        ),
      }}
      className="animate-grad-drift lg:col-span-7"
    >
      {next ? <NextLessonBody next={next} /> : null}
    </HomeBlock>
  );
}

function TimelineSkeleton() {
  return (
    <div className="grid gap-12">
      {[0, 1, 2].map((i) => (
        <div key={i} className="grid grid-cols-[3rem_1fr] gap-12">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-[48px] w-full" />
        </div>
      ))}
    </div>
  );
}

function Timeline({ lessons, nowMinutes }: { lessons: LessonOut[]; nowMinutes: number }) {
  const { t } = useLocale();
  const nowLabel = `${String(Math.floor(nowMinutes / 60)).padStart(2, "0")}:${String(nowMinutes % 60).padStart(2, "0")}`;
  // The "now" line goes before the first lesson that has not ended and has not started.
  const lineBefore = lessons.findIndex((l) => minutesOf(l.starts_at) > nowMinutes);
  const last = lessons[lessons.length - 1];
  const afterAll = lineBefore === -1 && last !== undefined && nowMinutes >= minutesOf(last.ends_at);
  const line = (
    <li key="now-line" className="grid grid-cols-[3.5rem_1fr] items-center gap-12 py-4">
      <span className="text-right text-small font-bold tabular-nums text-signal">{nowLabel}</span>
      <span className="flex items-center gap-8">
        <span aria-hidden="true" className="h-[2px] flex-1 rounded-full bg-grad-accent" />
        <span className="text-small font-semibold text-signal">
          {t("homeTeacher.timeline.now")}
        </span>
      </span>
    </li>
  );
  const rows: React.ReactNode[] = [];
  lessons.forEach((lesson, i) => {
    if (i === lineBefore) rows.push(line);
    const start = minutesOf(lesson.starts_at);
    const end = minutesOf(lesson.ends_at);
    const past = nowMinutes >= end;
    const current = !past && nowMinutes >= start;
    rows.push(
      <li
        key={lesson.id}
        className={cx(
          "grid grid-cols-[3.5rem_1fr] gap-12 rounded-md py-8",
          current && "bg-signal-tint",
        )}
      >
        <p
          className={cx(
            "pl-4 text-right text-small font-semibold tabular-nums",
            past ? "text-sub" : "text-ink",
          )}
        >
          {lesson.starts_at}
          <span className="block font-normal text-sub">{lesson.ends_at}</span>
        </p>
        <div className="flex min-w-0 items-start gap-12 pr-8">
          <div className="min-w-0 flex-1">
            <p
              className={cx(
                "flex items-center gap-8 text-body font-semibold break-words",
                past ? "text-sub" : "text-ink",
              )}
            >
              {current ? <NowDot /> : null}
              <span className="min-w-0">{lesson.subject.name}</span>
            </p>
            <p className="text-small text-sub">
              {lesson.group.code}, {t(`lessonType.${lesson.lesson_type}`).toLowerCase()}
              {current
                ? `, ${t("homeTeacher.timeline.current")}`
                : past
                  ? `, ${t("homeTeacher.timeline.done")}`
                  : ""}
            </p>
          </div>
          {lesson.room ? (
            <Link
              to="/map"
              search={{ room: lesson.room.id }}
              aria-label={t("schedule.whereIs", { room: lesson.room.name })}
              className="rounded-sm transition-[scale] duration-state active:scale-97 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal"
            >
              <RoomPlate number={lesson.room.name} current={current} />
            </Link>
          ) : null}
        </div>
      </li>,
    );
  });
  if (afterAll) rows.push(line);
  return <StaggerList className="grid gap-4 border-l-0">{rows}</StaggerList>;
}

function TimelineBlock({ teacherId }: { teacherId: string }) {
  const { t } = useLocale();
  const today = useToday();
  const load = useHomeLoad(
    (api) => loadSchedule(api, teacherId, today.iso),
    [teacherId, today.iso],
  );
  const todays = load.data ? lessonsOn(load.data.lessons, load.data.term, today.iso) : [];
  return (
    <HomeBlock
      index={1}
      title={t("homeTeacher.timeline.title")}
      state={load.state === "ready" && todays.length === 0 ? "empty" : load.state}
      onRetry={load.retry}
      skeleton={<TimelineSkeleton />}
      empty={{
        title: t("homeTeacher.timeline.emptyTitle"),
        text: t("homeTeacher.timeline.emptyText"),
        action: (
          <Link to="/schedule" className={buttonClass("secondary")}>
            {t("homeTeacher.openSchedule")}
          </Link>
        ),
      }}
    >
      <Timeline lessons={todays} nowMinutes={today.nowMinutes} />
    </HomeBlock>
  );
}

async function loadGaps(api: HomeApi, teacherId: string, today: string): Promise<Gap[]> {
  const schedule = await loadSchedule(api, teacherId, today);
  if (!schedule) return [];
  const { term, lessons } = schedule;
  const gaps = await Promise.all(
    pairsOf(lessons).map(async (pair) => {
      const grades: GradeOut[] = await api.grades.list({
        group_id: pair.groupId,
        subject_id: pair.subjectId,
        term_id: term.id,
      });
      return gapOf(pair, lessons, term, grades, today);
    }),
  );
  return gaps
    .filter((g): g is Gap => g !== null)
    .sort((a, b) => b.unfilled - a.unfilled || a.groupCode.localeCompare(b.groupCode));
}

function GapsSkeleton() {
  return (
    <div className="grid gap-12">
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-[40px] w-full" />
      ))}
    </div>
  );
}

function GapsBlock({ teacherId }: { teacherId: string }) {
  const { t, locale } = useLocale();
  const today = useToday();
  const load = useHomeLoad((api) => loadGaps(api, teacherId, today.iso), [teacherId, today.iso]);
  const gaps = load.data ?? [];
  return (
    <HomeBlock
      index={2}
      title={t("homeTeacher.gaps.title")}
      state={load.state === "ready" && gaps.length === 0 ? "empty" : load.state}
      onRetry={load.retry}
      skeleton={<GapsSkeleton />}
      empty={{
        title: t("homeTeacher.gaps.emptyTitle"),
        text: t("homeTeacher.gaps.emptyText"),
        action: (
          <Link to="/grades" className={buttonClass("secondary")}>
            {t("homeTeacher.gaps.openJournal")}
          </Link>
        ),
      }}
      className="lg:col-span-7"
    >
      <p className="mb-8 text-small text-sub">
        {t("homeTeacher.gaps.summary", { n: gaps.length })}
      </p>
      <StaggerList className="grid divide-y divide-line">
        {gaps.slice(0, GAP_ROWS).map((gap) => (
          <li key={`${gap.groupId}|${gap.subjectId}`}>
            <Link
              to="/grades"
              search={journalSearch({
                group: gap.groupId,
                subject: gap.subjectId,
                date: gap.since,
              })}
              className="-mx-8 grid grid-cols-[1fr_auto] items-center gap-x-12 rounded-md px-8 py-8 transition-[background-color,scale] duration-state hover:bg-paper active:scale-97 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal"
            >
              <span className="min-w-0">
                <span className="block text-body font-semibold break-words text-ink">
                  {gap.groupCode}, {gap.subjectName}
                </span>
                <span className="block text-small text-sub">
                  {t("homeTeacher.gaps.since", { date: formatDayMonth(gap.since, locale) })}
                </span>
              </span>
              <span className="rounded-full bg-signal-tint px-12 py-4 text-small font-bold tabular-nums text-signal">
                {t("homeTeacher.gaps.empty", { n: gap.unfilled })}
              </span>
            </Link>
          </li>
        ))}
      </StaggerList>
    </HomeBlock>
  );
}

interface Load {
  groups: number;
  students: number;
  week: number;
}

async function loadStats(api: HomeApi, teacherId: string, today: string): Promise<Load | null> {
  const schedule = await loadSchedule(api, teacherId, today);
  if (!schedule || schedule.lessons.length === 0) return null;
  const groupIds = [...new Set(schedule.lessons.map((l) => l.group.id))];
  const members = await Promise.all(groupIds.map((id) => api.structure.listMembers(id)));
  const students = new Set(members.flatMap((rows) => rows.map((m) => m.id)));
  return {
    groups: groupIds.length,
    students: students.size,
    week: lessonsThisWeek(schedule.lessons, schedule.term, today),
  };
}

function StatsSkeleton() {
  return (
    <div className="grid grid-cols-3 gap-12">
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-[56px] w-full" />
      ))}
    </div>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid min-w-0 content-start gap-4">
      <dd className="text-headline font-extrabold text-ink">{children}</dd>
      <dt className="text-small text-sub text-pretty break-words">{label}</dt>
    </div>
  );
}

function StatsBlock({ teacherId }: { teacherId: string }) {
  const { t } = useLocale();
  const today = useToday();
  const load = useHomeLoad((api) => loadStats(api, teacherId, today.iso), [teacherId, today.iso]);
  return (
    <HomeBlock
      index={3}
      tone="tile"
      title={t("homeTeacher.stats.title")}
      state={load.state === "ready" && !load.data ? "empty" : load.state}
      onRetry={load.retry}
      skeleton={<StatsSkeleton />}
      empty={{
        title: t("homeTeacher.stats.emptyTitle"),
        text: t("homeTeacher.stats.emptyText"),
        action: (
          <Link to="/schedule" className={buttonClass("secondary")}>
            {t("homeTeacher.openSchedule")}
          </Link>
        ),
      }}
    >
      {load.data ? (
        <dl className="grid grid-cols-3 gap-12">
          <Stat label={t("homeTeacher.stats.groups")}>
            <CountUp value={load.data.groups} />
          </Stat>
          <Stat label={t("homeTeacher.stats.students")}>
            <Link
              to="/students"
              className="rounded-sm underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal"
            >
              <CountUp value={load.data.students} />
            </Link>
          </Stat>
          <Stat label={t("homeTeacher.stats.week")}>
            <CountUp value={load.data.week} />
          </Stat>
        </dl>
      ) : null}
    </HomeBlock>
  );
}

/** Teacher home (FE4 R2): the next lesson, today by the clock, journals with gaps, my load. */
export default function TeacherHome() {
  const { me } = useAuth();
  if (!me || me.kind !== "user") return null;
  return (
    <HomeGrid>
      <NextLessonBlock teacherId={me.id} />
      <div className="grid content-start gap-16 lg:col-start-8 lg:col-span-5 lg:row-span-2 lg:row-start-1">
        <TimelineBlock teacherId={me.id} />
        <BestStudentsBlock index={4} />
        <StatsBlock teacherId={me.id} />
      </div>
      <GapsBlock teacherId={me.id} />
    </HomeGrid>
  );
}
