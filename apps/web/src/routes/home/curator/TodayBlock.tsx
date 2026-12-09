import { Link } from "@tanstack/react-router";
import { useRef } from "react";
import type { LessonOut } from "@nova/api-client";
import { cx } from "../../../lib/cx";
import { useLocale } from "../../../lib/i18n";
import { useAuth } from "../../../lib/useAuth";
import { buttonClass } from "../../../ui/Button";
import { RoomPlate } from "../../../ui/RoomPlate";
import { Skeleton } from "../../../ui/States";
import { HomeBlock } from "../HomeBlock";
import { useHomeLoad, useToday } from "../useHomeLoad";
import { isNow, loadCurated, planDay, type DayPlan } from "./data";
import { SignalDot, useRowsEntrance } from "./Stagger";

/** Lessons listed on the hero; the rest of that day is a count. */
const SHOWN = 5;

function Skeletons() {
  return (
    <div className="grid gap-12">
      <Skeleton className="h-20 w-1/2" />
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-center gap-12">
          <Skeleton className="h-48 w-plate" />
          <div className="grid flex-1 gap-6">
            <Skeleton className="h-16 w-2/3" />
            <Skeleton className="h-12 w-1/2" />
          </div>
        </div>
      ))}
    </div>
  );
}

function LessonRow({
  lesson,
  now,
  showNow,
}: {
  lesson: LessonOut;
  now: boolean;
  showNow: boolean;
}) {
  const { t } = useLocale();
  return (
    <li className="flex items-center gap-12">
      {lesson.room ? (
        <RoomPlate number={lesson.room.name} size="md" />
      ) : (
        <span className="inline-flex min-h-[48px] min-w-plate items-center justify-center rounded-sm bg-plate px-8 text-center text-micro text-plate-sub">
          {t("homeCurator.today.noRoom")}
        </span>
      )}
      <div className="grid min-w-0 flex-1 gap-4">
        <p className="flex flex-wrap items-center gap-x-10 gap-y-4 text-body font-semibold tabular-nums">
          <span>
            {lesson.starts_at}-{lesson.ends_at}
          </span>
          {showNow && now ? (
            <span className="inline-flex items-center gap-6 text-small font-semibold">
              <SignalDot />
              {t("homeCurator.today.now")}
            </span>
          ) : null}
        </p>
        <p className="break-words text-body font-medium">{lesson.subject.name}</p>
        <p className="flex flex-wrap gap-x-12 gap-y-4 break-words text-small text-on-grad-sub">
          <span>{t(`lessonType.${lesson.lesson_type}`)}</span>
          <span>{lesson.teacher.full_name ?? ""}</span>
          <span translate="no">{lesson.group.code}</span>
        </p>
      </div>
    </li>
  );
}

function Day({ plan, nowMinutes }: { plan: DayPlan; nowMinutes: number }) {
  const { t, locale } = useLocale();
  const list = useRef<HTMLUListElement>(null);
  useRowsEntrance(list);
  const date = new Date(`${plan.date}T12:00:00`).toLocaleDateString(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const lead =
    plan.kind === "today"
      ? t("homeCurator.today.dayToday")
      : plan.kind === "done"
        ? t("homeCurator.today.dayDone", { date })
        : t("homeCurator.today.dayNone", { date });
  const shown = plan.lessons.slice(0, SHOWN);
  const rest = plan.lessons.length - shown.length;
  return (
    <div className="grid gap-16">
      <p className="text-lead text-on-grad-sub first-letter:uppercase">{lead}</p>
      <ul ref={list} className={cx("grid gap-12")}>
        {shown.map((lesson) => (
          <LessonRow
            key={lesson.id}
            lesson={lesson}
            now={plan.kind === "today" && isNow(lesson, nowMinutes)}
            showNow={plan.kind === "today"}
          />
        ))}
      </ul>
      {rest > 0 ? (
        <p className="text-small text-on-grad-sub">
          {t("homeCurator.today.more", { count: rest })}
        </p>
      ) : null}
    </div>
  );
}

/** Hero: the classes of the curated groups, now and next. */
export function TodayBlock({ index, className }: { index: number; className: string }) {
  const { t } = useLocale();
  const { me } = useAuth();
  const { iso, nowMinutes } = useToday();
  const meId = me?.id ?? "";
  const load = useHomeLoad(
    async (api) => {
      const { groups, term } = await loadCurated(api, meId, iso);
      if (!term || groups.length === 0) return { plan: null, groups: groups.length };
      const lessons = await api.structure.listLessons({ term_id: term.id });
      const ids = new Set(groups.map((g) => g.id));
      return { lessons, term, ids, groups: groups.length };
    },
    [meId, iso],
  );

  const data = load.data;
  const plan =
    data && "lessons" in data && data.term && data.ids
      ? planDay(data.lessons, data.term, iso, nowMinutes, data.ids)
      : null;
  const state = load.state === "ready" && !plan ? "empty" : load.state;
  const scheduleLink = (
    <Link to="/schedule" className={buttonClass("secondary")}>
      {t("homeCurator.today.emptyAction")}
    </Link>
  );
  return (
    <HomeBlock
      index={index}
      tone="hero"
      title={t("homeCurator.today.title")}
      state={state}
      onRetry={load.retry}
      skeleton={<Skeletons />}
      empty={{
        title: t("homeCurator.today.emptyTitle"),
        text: t("homeCurator.today.emptyText"),
        action: scheduleLink,
      }}
      className={className}
      action={
        <Link
          to="/schedule"
          className="relative rounded-sm text-small font-semibold text-on-grad underline underline-offset-4 after:absolute after:-inset-x-8 after:-inset-y-12 after:content-['']"
        >
          {t("homeCurator.today.scheduleLink")}
        </Link>
      }
    >
      {plan ? <Day plan={plan} nowMinutes={nowMinutes} /> : null}
    </HomeBlock>
  );
}
