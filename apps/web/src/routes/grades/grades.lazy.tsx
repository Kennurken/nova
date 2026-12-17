import { createLazyRoute, useNavigate } from "@tanstack/react-router";
import { isStudent } from "../../lib/roles";
import { useAuth } from "../../lib/useAuth";
import { GradesJournal } from "./GradesJournal";
import type { JournalSearch } from "./links";
import { StudentJournal } from "./StudentJournal";

function sameSearch(a: JournalSearch, b: JournalSearch): boolean {
  return a.group === b.group && a.subject === b.subject && a.term === b.term && a.date === b.date;
}

function GradesRoute() {
  const search: JournalSearch = Route.useSearch();
  const navigate = useNavigate();
  const { me } = useAuth();
  if (isStudent(me?.role)) {
    return (
      <StudentJournal
        initial={search}
        onTermChange={(term) =>
          void navigate({ to: "/grades", search: term ? { term } : {}, replace: true })
        }
      />
    );
  }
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
