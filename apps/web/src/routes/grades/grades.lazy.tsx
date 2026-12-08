import { createLazyRoute, useNavigate } from "@tanstack/react-router";
import { GradesJournal } from "./GradesJournal";
import type { JournalSearch } from "./links";

function sameSearch(a: JournalSearch, b: JournalSearch): boolean {
  return a.group === b.group && a.subject === b.subject && a.term === b.term && a.date === b.date;
}

function GradesRoute() {
  const search: JournalSearch = Route.useSearch();
  const navigate = useNavigate();
  return (
    <GradesJournal
      initial={search}
      onSelectionChange={(next) => {
        if (sameSearch(next, search)) return;
        void navigate({ to: "/grades", search: next, replace: true });
      }}
    />
  );
}

export const Route = createLazyRoute("/app/grades")({ component: GradesRoute });
