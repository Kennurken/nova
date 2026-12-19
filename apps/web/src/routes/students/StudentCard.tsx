import {
  contactUrl,
  type GradeOut,
  type LessonOut,
  type ProfileOut,
  type StudentCard as StudentCardData,
} from "@nova/api-client";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { gradesApi, profilesApi, structureApi, studentsApi } from "../../lib/authStore";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { animate } from "../../lib/motion";
import { Avatar } from "../../ui/Avatar";
import { DataTable, type Column } from "../../ui/DataTable";
import { ChevronDownIcon } from "../../ui/icons";
import { ErrorState, Skeleton } from "../../ui/States";
import { OutLink, shownContact } from "../profile/contact";
import { frameRing } from "../shop/catalog";

/** Low score threshold, the same one the journal uses (FE5). */
const LOW_SCORE = 50;

export type CardTab = "grades" | "schedule";
const TABS: readonly CardTab[] = ["grades", "schedule"];

interface CardData {
  card: StudentCardData;
  /** Photo, frame and shown contacts (DF5). Null when it did not load: the card lives without. */
  profile: ProfileOut | null;
  grades: GradeOut[];
  subjects: Map<string, string>;
  lessons: LessonOut[];
}

async function loadCard(studentId: string): Promise<CardData> {
  // Only the lessons wait for the card (they need its group); the rest starts at once.
  const cardCall = studentsApi.get(studentId);
  const [card, profile, grades, subjects, lessons] = await Promise.all([
    cardCall,
    profilesApi.get(studentId).catch(() => null),
    gradesApi.list({ student_id: studentId }),
    structureApi.listSubjects(),
    cardCall.then((found) => structureApi.listLessons({ group_id: found.group_id })),
  ]);
  return {
    card,
    profile,
    // Newest first: the card answers "how is this student doing lately".
    grades: [...grades].sort((a, b) => (b.held_on ?? "").localeCompare(a.held_on ?? "")),
    subjects: new Map(subjects.map((s) => [s.id, s.name])),
    lessons: [...lessons].sort(
      (a, b) => a.weekday - b.weekday || a.starts_at.localeCompare(b.starts_at),
    ),
  };
}

type Loaded = { id: string; data: CardData } | { id: string; error: true };

/**
 * One student's card. While the next student loads, the previous card stays in
 * place, dimmed, so the column never collapses; the new one fades in over 160 ms.
 */
export function StudentCard({
  studentId,
  tab,
  onTab,
  onBack,
  headingRef,
  profileLink,
}: {
  studentId: string;
  tab: CardTab;
  onTab: (tab: CardTab) => void;
  onBack: () => void;
  headingRef?: Ref<HTMLHeadingElement>;
  /** A link to the student's profile, under the facts. */
  profileLink?: ReactNode;
}) {
  const { t, locale } = useLocale();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);
  const body = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    loadCard(studentId).then(
      (data) => {
        if (!cancelled) setLoaded({ id: studentId, data });
      },
      () => {
        if (!cancelled) setLoaded({ id: studentId, error: true });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [studentId, attempt, locale]);

  const shownId = loaded?.id;
  const pending = shownId !== studentId;
  const data = loaded && "data" in loaded ? loaded.data : null;

  // A new student's content arrives: fade it in. The first card does not animate.
  const firstShown = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!data || !body.current) return;
    if (firstShown.current === undefined) {
      firstShown.current = data.card.id;
      return;
    }
    const fade = animate(body.current, [{ opacity: 0 }, { opacity: 1 }], { duration: "exit" });
    return () => fade?.cancel();
  }, [data]);

  const dateFormat = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
  const formatDate = (iso: string | null) =>
    iso ? dateFormat.format(new Date(`${iso}T00:00:00`)) : "";

  // Midterms and the exam have no date: their kind says more than an empty cell.
  const whenOf = (g: GradeOut) =>
    g.held_on ? formatDate(g.held_on) : t(`gradeKind.${g.kind}` as const);

  const gradeColumns: Column<GradeOut>[] = [
    {
      id: "subject",
      header: t("students.card.gradeSubjectColumn"),
      // On a phone the date column is hidden and the date sits under the subject instead.
      cell: (g) => (
        <span className="grid">
          <span>{data?.subjects.get(g.subject_id) ?? ""}</span>
          <span className="text-small text-sub stack:hidden">{whenOf(g)}</span>
        </span>
      ),
    },
    {
      id: "date",
      header: t("students.card.gradeDateColumn"),
      numeric: true,
      secondary: true,
      cell: whenOf,
    },
    {
      id: "points",
      header: t("students.card.gradePointsColumn"),
      numeric: true,
      cell: (g) =>
        g.points < LOW_SCORE ? (
          <span className="font-bold text-busy">
            {g.points}
            <span className="sr-only">, {t("grades.lowScore")}</span>
          </span>
        ) : (
          g.points
        ),
    },
  ];

  const lessonColumns: Column<LessonOut>[] = [
    {
      id: "weekday",
      header: t("students.card.scheduleDayColumn"),
      // ISO weekday 1-7, same range the structure API validates it to.
      cell: (l) => t(`weekday.${l.weekday}` as `weekday.${1 | 2 | 3 | 4 | 5 | 6 | 7}`),
    },
    {
      id: "time",
      header: t("students.card.scheduleTimeColumn"),
      numeric: true,
      cell: (l) => `${l.starts_at}–${l.ends_at}`,
    },
    {
      id: "subject",
      header: t("students.card.scheduleSubjectColumn"),
      cell: (l) => l.subject.name,
    },
    {
      id: "teacher",
      header: t("students.card.scheduleTeacherColumn"),
      cell: (l) => l.teacher.full_name,
      secondary: true,
    },
    {
      id: "room",
      header: t("students.card.scheduleRoomColumn"),
      cell: (l) => l.room?.name ?? "",
      secondary: true,
    },
  ];

  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  function onTabKey(event: KeyboardEvent<HTMLDivElement>) {
    const index = TABS.indexOf(tab);
    const last = TABS.length - 1;
    const next =
      event.key === "ArrowRight"
        ? index === last
          ? 0
          : index + 1
        : event.key === "ArrowLeft"
          ? index === 0
            ? last
            : index - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    onTab(TABS[next] ?? "grades");
    tabs.current[next]?.focus();
  }

  const card = data?.card;
  const profile = data?.profile ?? null;
  const whatsapp = profile?.contacts.whatsapp;
  const name = card ? (card.full_name ?? card.login) : "";
  const failed = loaded !== null && !pending && "error" in loaded;

  return (
    <section
      aria-labelledby="student-card-name"
      aria-busy={pending}
      className="min-w-0 rounded-lg border border-line bg-surface"
    >
      <div className="border-b border-line px-16 pt-12 pb-16">
        <button
          type="button"
          onClick={onBack}
          className="-ml-8 mb-4 inline-flex min-h-control items-center rounded-sm px-8 text-small font-medium text-signal hover:underline touch:min-h-tap @min-[56rem]/students:hidden"
        >
          <ChevronDownIcon aria-hidden="true" className="mr-4 rotate-90" />
          {t("students.card.back")}
        </button>
        <div className="flex items-start gap-16">
          {card ? (
            <span aria-hidden="true" className="w-[64px] shrink-0">
              <Avatar
                name={name}
                photo={profile?.photo ?? null}
                ring={frameRing(profile?.cosmetics.frame ?? null)}
                className="w-full"
              />
            </span>
          ) : failed ? null : (
            <Skeleton className="size-[64px] shrink-0 rounded-lg" />
          )}
          <div className="min-w-0 flex-1">
            <h2
              id="student-card-name"
              ref={headingRef}
              tabIndex={-1}
              className="text-[22px] leading-tight font-bold tracking-[-0.01em] text-balance [overflow-wrap:anywhere] focus:outline-none"
            >
              {card ? name : <Skeleton className="h-[28px] w-2/3" />}
            </h2>
            {card ? (
              <dl className="mt-8 flex flex-wrap items-baseline gap-x-24 gap-y-4 text-small">
                <div className="flex gap-6">
                  <dt className="text-sub">{t("students.card.groupLabel")}</dt>
                  <dd className="font-medium">{card.group_code}</dd>
                </div>
                <div className="flex min-w-0 gap-6">
                  <dt className="text-sub">{t("students.card.loginLabel")}</dt>
                  <dd className="font-medium [overflow-wrap:anywhere]">{card.login}</dd>
                </div>
                {card.curator_name ? (
                  <div className="flex min-w-0 gap-6">
                    <dt className="shrink-0 text-sub">{t("students.card.curatorLabel")}</dt>
                    <dd className="[overflow-wrap:anywhere]">{card.curator_name}</dd>
                  </div>
                ) : null}
                {/* The API sends a number only when the student shows it, so "none" may be either. */}
                {profile ? (
                  <div className="flex min-w-0 flex-wrap items-baseline gap-x-6">
                    <dt className="text-sub">{t("profile.service.whatsapp")}</dt>
                    <dd>
                      {whatsapp ? (
                        <OutLink href={contactUrl("whatsapp", whatsapp.value)}>
                          {shownContact("whatsapp", whatsapp.value)}
                        </OutLink>
                      ) : (
                        t("students.card.whatsappNone")
                      )}
                    </dd>
                  </div>
                ) : null}
              </dl>
            ) : failed ? null : (
              <Skeleton className="mt-8 h-[20px] w-1/2" />
            )}
            {card ? profileLink : null}
          </div>
        </div>
      </div>

      {failed ? (
        <ErrorState
          title={t("students.card.loadError")}
          onRetry={() => {
            setLoaded(null);
            setAttempt((n) => n + 1);
          }}
        />
      ) : (
        <div
          ref={body}
          className={cx(
            "transition-opacity duration-exit ease-out",
            pending && data && "opacity-50",
          )}
        >
          <div
            role="tablist"
            aria-label={t("students.card.tabsLabel")}
            onKeyDown={onTabKey}
            className="flex gap-4 px-8 shadow-[inset_0_-1px_0_var(--color-line)]"
          >
            {TABS.map((key, index) => {
              const selected = key === tab;
              return (
                <button
                  key={key}
                  ref={(node) => {
                    tabs.current[index] = node;
                  }}
                  type="button"
                  role="tab"
                  id={`student-tab-${key}`}
                  aria-selected={selected}
                  aria-controls="student-tabpanel"
                  tabIndex={selected ? 0 : -1}
                  onClick={() => onTab(key)}
                  className={cx(
                    "min-h-control border-b-2 px-8 font-semibold whitespace-nowrap transition-colors duration-state touch:min-h-tap",
                    selected
                      ? "border-signal text-ink"
                      : "border-transparent text-sub hover:text-ink",
                  )}
                >
                  {t(key === "grades" ? "students.card.gradesTab" : "students.card.scheduleTab")}
                </button>
              );
            })}
          </div>
          <div
            role="tabpanel"
            id="student-tabpanel"
            aria-labelledby={`student-tab-${tab}`}
            tabIndex={0}
            className="focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-signal"
          >
            {tab === "grades" ? (
              <DataTable
                caption={t("students.card.gradesTab")}
                columns={gradeColumns}
                rows={data?.grades ?? []}
                rowKey={(g) => g.id}
                loading={!data}
                empty={{ title: t("students.card.noGrades") }}
              />
            ) : (
              <DataTable
                caption={t("students.card.scheduleTab")}
                columns={lessonColumns}
                rows={data?.lessons ?? []}
                rowKey={(l) => l.id}
                loading={!data}
                empty={{ title: t("students.card.noLessons") }}
              />
            )}
          </div>
        </div>
      )}
    </section>
  );
}
