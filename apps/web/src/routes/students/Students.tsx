import type { GradeOut, GroupOut, LessonOut, StudentCard, StudentOut } from "@zofu/api-client";
import { useEffect, useState } from "react";
import { gradesApi, structureApi, studentsApi } from "../../lib/authStore";
import { useLocale } from "../../lib/i18n";
import { DataTable, type Column } from "../../ui/DataTable";
import { PageHeader } from "../../ui/PageHeader";
import { Panel } from "../../ui/Panel";
import { EmptyState } from "../../ui/States";
import { TextField } from "../../ui/TextField";

const MIN_QUERY = 2;

interface CardData {
  card: StudentCard;
  grades: GradeOut[];
  subjects: Map<string, string>;
  lessons: LessonOut[];
}

async function loadCard(studentId: string): Promise<CardData> {
  const card = await studentsApi.get(studentId);
  const [grades, subjects, lessons] = await Promise.all([
    gradesApi.list({ student_id: studentId }),
    structureApi.listSubjects(),
    structureApi.listLessons({ group_id: card.group_id }),
  ]);
  return { card, grades, subjects: new Map(subjects.map((s) => [s.id, s.name])), lessons };
}

function StudentCardPanel({ studentId, onBack }: { studentId: string; onBack: () => void }) {
  const { t } = useLocale();
  const [data, setData] = useState<CardData | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadCard(studentId).then((result) => {
      if (!cancelled) setData(result);
    });
    return () => {
      cancelled = true;
    };
  }, [studentId]);

  const gradeColumns: Column<GradeOut>[] = [
    {
      id: "subject",
      header: t("students.card.gradeSubjectColumn"),
      cell: (g) => data?.subjects.get(g.subject_id) ?? "—",
    },
    {
      id: "kind",
      header: t("students.card.gradeKindColumn"),
      cell: (g) => t(`gradeKind.${g.kind}` as const),
    },
    { id: "date", header: t("students.card.gradeDateColumn"), cell: (g) => g.held_on ?? "—" },
    {
      id: "points",
      header: t("students.card.gradePointsColumn"),
      numeric: true,
      cell: (g) => g.points,
    },
  ];

  const lessonColumns: Column<LessonOut>[] = [
    {
      id: "weekday",
      header: t("students.card.scheduleTitle"),
      // ISO weekday 1-7, same range the structure API validates it to.
      cell: (l) => t(`weekday.${l.weekday}` as `weekday.${1 | 2 | 3 | 4 | 5 | 6 | 7}`),
    },
    { id: "time", header: "", cell: (l) => `${l.starts_at}–${l.ends_at}` },
    { id: "subject", header: "", cell: (l) => l.subject.name },
    { id: "teacher", header: "", cell: (l) => l.teacher.full_name, secondary: true },
    { id: "room", header: "", cell: (l) => l.room?.name ?? "—", secondary: true },
  ];

  return (
    <Panel
      title={data?.card.full_name ?? data?.card.login ?? ""}
      action={
        <button
          type="button"
          onClick={onBack}
          className="text-small font-medium text-signal hover:underline"
        >
          {t("students.card.back")}
        </button>
      }
      padded
    >
      {!data ? null : (
        <div className="grid gap-20">
          <p className="text-sub">
            {data.card.login} · {data.card.group_code}
            {data.card.curator_name ? ` · ${t("role.curator")}: ${data.card.curator_name}` : ""}
          </p>
          <section>
            <h3 className="mb-8 text-section-title font-bold">{t("students.card.gradesTitle")}</h3>
            <DataTable
              caption={t("students.card.gradesTitle")}
              columns={gradeColumns}
              rows={data.grades}
              rowKey={(g) => g.id}
              empty={{ title: t("students.card.noGrades") }}
            />
          </section>
          <section>
            <h3 className="mb-8 text-section-title font-bold">
              {t("students.card.scheduleTitle")}
            </h3>
            <DataTable
              caption={t("students.card.scheduleTitle")}
              columns={lessonColumns}
              rows={data.lessons}
              rowKey={(l) => l.id}
              empty={{ title: t("students.card.noLessons") }}
            />
          </section>
        </div>
      )}
    </Panel>
  );
}

export function Students() {
  const { t } = useLocale();
  const [groups, setGroups] = useState<GroupOut[] | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<StudentOut[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    structureApi.listGroups().then(setGroups);
  }, []);

  useEffect(() => {
    const text = query.trim();
    // Too short to search: the panel below is hidden for this `query` anyway, so any
    // stale `results` from a longer, earlier query just sits there unseen.
    if (text.length < MIN_QUERY) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      studentsApi.search({ q: text }).then((rows) => {
        if (!cancelled) setResults(rows);
      });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  if (selected) {
    return (
      <>
        <PageHeader title={t("students.title")} />
        <StudentCardPanel studentId={selected} onBack={() => setSelected(null)} />
      </>
    );
  }

  return (
    <>
      <PageHeader title={t("students.title")} lede={t("students.lede")} />
      <div className="grid max-w-content gap-20">
        <Panel title={t("students.groupsTitle")} padded>
          {groups === null ? null : groups.length === 0 ? (
            <EmptyState title={t("students.noResults")} />
          ) : (
            <ul className="flex flex-wrap gap-8">
              {groups.map((group) => (
                <li
                  key={group.id}
                  className="rounded-sm border border-line bg-paper px-10 py-4 text-small font-medium"
                >
                  {group.code}
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <TextField
          label={t("students.searchLabel")}
          hint={t("students.searchHint")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />

        {query.trim().length >= MIN_QUERY ? (
          <Panel padded={results !== null && results.length === 0}>
            {results === null ? null : results.length === 0 ? (
              <EmptyState title={t("students.noResults")} text={t("students.noResultsText")} />
            ) : (
              <ul className="grid gap-4">
                {results.map((student) => (
                  <li key={student.id}>
                    <button
                      type="button"
                      onClick={() => setSelected(student.id)}
                      className="flex w-full items-baseline justify-between gap-8 rounded-sm px-12 py-10 text-left hover:bg-paper"
                    >
                      <span className="font-medium">{student.full_name ?? student.login}</span>
                      <span className="text-small text-sub">
                        {student.login} · {student.group_code}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        ) : null}
      </div>
    </>
  );
}
