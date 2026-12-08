import { createLazyRoute, useNavigate } from "@tanstack/react-router";
import { Schedule } from "./Schedule";
import type { ScheduleSearch } from "./links";

function ScheduleRoute() {
  const search: ScheduleSearch = Route.useSearch();
  const navigate = useNavigate();
  return (
    <Schedule
      initial={search}
      onSelectionChange={(next) => {
        if (next.group === search.group && next.week === search.week) return;
        void navigate({ to: "/schedule", search: next, replace: true });
      }}
    />
  );
}

export const Route = createLazyRoute("/app/schedule")({ component: ScheduleRoute });
