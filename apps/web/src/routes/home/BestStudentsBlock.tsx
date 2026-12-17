import { Link } from "@tanstack/react-router";
import { useLocale } from "../../lib/i18n";
import { Avatar } from "../../ui/Avatar";
import { Skeleton } from "../../ui/States";
import { oneDecimal, StudentName } from "../rating/parts";
import { HomeBlock } from "./HomeBlock";
import { currentTerm } from "./HomeHero";
import { useHomeLoad, useToday } from "./useHomeLoad";

/** The best student of each department the person works with (DF6); the name opens the profile. */
export function BestStudentsBlock({ index, className }: { index: number; className?: string }) {
  const { t, locale } = useLocale();
  const today = useToday();
  const load = useHomeLoad(
    async (api) => {
      const term = currentTerm(await api.structure.listTerms({ on: today.iso }));
      return term ? api.ratings.departments(term.id) : [];
    },
    [today.iso],
  );
  const best = load.data ?? [];
  const one = new Set(best.map((row) => row.department.code)).size <= 1;
  return (
    <HomeBlock
      index={index}
      title={t(one ? "rating.best.titleOne" : "rating.best.title")}
      action={
        <Link
          to="/rating"
          className="inline-flex items-center text-small font-medium text-signal hover:underline touch:min-h-tap"
        >
          {t("rating.best.open")}
        </Link>
      }
      state={load.state === "ready" && best.length === 0 ? "empty" : load.state}
      onRetry={load.retry}
      skeleton={
        <div className="flex items-center gap-12">
          <Skeleton className="size-[56px] rounded-lg" />
          <div className="grid flex-1 gap-8">
            <Skeleton className="h-16 w-2/3" />
            <Skeleton className="h-12 w-1/2" />
          </div>
        </div>
      }
      empty={{ title: t("rating.best.emptyTitle"), text: t("rating.best.emptyText") }}
      {...(className ? { className } : {})}
    >
      <ul className="grid gap-16">
        {best.map((row) => (
          <li key={row.student_id} className="relative flex items-center gap-12">
            <Avatar name={row.full_name ?? ""} photo={row.photo} className="w-[56px]" />
            <div className="grid min-w-0 flex-1 gap-2">
              <StudentName entry={row} />
              <span className="text-small text-sub [overflow-wrap:anywhere]">
                {row.group_code}, {row.department.name}
              </span>
            </div>
            <span className="text-page-title font-bold tabular-nums">
              <span className="sr-only">{t("homeStudent.average")}: </span>
              {oneDecimal(row.average, locale)}
            </span>
          </li>
        ))}
      </ul>
    </HomeBlock>
  );
}
