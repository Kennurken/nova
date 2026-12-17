import { ApiError } from "@nova/api-client";
import { useLocale } from "../../../lib/i18n";
import { Skeleton } from "../../../ui/States";
import { HomeBlock } from "../HomeBlock";
import { useHomeLoad } from "../useHomeLoad";

/**
 * Where the student studies (DF4): course, group, curator, department, faculty. One row of
 * facts under the greeting; a fact the university has not filled is left out.
 */
export function StudyBlock({ index, className }: { index: number; className: string }) {
  const { t } = useLocale();
  const load = useHomeLoad(
    (api) =>
      api.students.me().catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }),
    [],
  );
  const place = load.data;
  const facts = place
    ? [
        {
          label: t("homeStudent.study.course"),
          value: place.course === null ? null : String(place.course),
        },
        { label: t("homeStudent.study.group"), value: place.group_code },
        { label: t("homeStudent.study.curator"), value: place.curator_name },
        { label: t("homeStudent.study.department"), value: place.department.name },
        { label: t("homeStudent.study.faculty"), value: place.faculty.name },
      ].filter((fact) => fact.value)
    : [];
  return (
    <HomeBlock
      index={index}
      title={t("homeStudent.study.title")}
      state={load.state === "ready" && !place ? "empty" : load.state}
      onRetry={load.retry}
      skeleton={<Skeleton className="h-[44px] w-full" />}
      empty={{
        title: t("homeStudent.study.emptyTitle"),
        text: t("homeStudent.study.emptyText"),
      }}
      className={className}
    >
      <dl className="grid grid-cols-2 gap-x-24 gap-y-12 stack:flex stack:flex-wrap stack:gap-x-[40px]">
        {facts.map((fact) => (
          // On a phone the short facts pair up and the long names take a line each.
          <div
            key={fact.label}
            className={fact.value && fact.value.length > 12 ? "col-span-2 min-w-0" : "min-w-0"}
          >
            <dt className="text-small text-sub">{fact.label}</dt>
            <dd className="font-semibold text-ink [overflow-wrap:anywhere]">{fact.value}</dd>
          </div>
        ))}
      </dl>
    </HomeBlock>
  );
}
