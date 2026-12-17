import { createLazyRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useRef } from "react";
import type { Role } from "@nova/types";
import { isStudent } from "../../lib/roles";
import { useAuth } from "../../lib/useAuth";
import { Students } from "./Students";

/** Roles with `students:search` on the API (`app/auth/permissions.py`): search and the card. */
const SEARCH_ROLES: ReadonlySet<Role> = new Set([
  "curator",
  "dean_office",
  "rectorate",
  "university_admin",
]);

function StudentsRoute() {
  const { me } = useAuth();
  const { group, student } = Route.useSearch();
  const navigate = useNavigate();
  const router = useRouter();
  // True while the open card sits on a history entry this screen pushed: then the
  // card's own back button is the browser's Back, and the list returns as it was.
  const pushedCard = useRef(false);

  return (
    <Students
      initialGroup={group}
      classmatesOf={me && isStudent(me.role) ? me.id : undefined}
      canSearch={me ? SEARCH_ROLES.has(me.role) : false}
      student={student}
      profileLink={(studentId, name) => (
        <Link
          to="/students/$studentId"
          params={{ studentId }}
          className="inline-flex min-h-[32px] items-center font-medium text-signal underline-offset-4 hover:underline touch:min-h-tap"
        >
          {name}
        </Link>
      )}
      onGroupChange={(next) => {
        if (next === group) return;
        void navigate({
          to: "/students",
          search: { ...(next ? { group: next } : {}), ...(student ? { student } : {}) },
          replace: true,
        });
      }}
      onStudentChange={(next, how) => {
        if (how === "back" && pushedCard.current) {
          pushedCard.current = false;
          router.history.back();
          return;
        }
        // The first card opened from the list gets its own entry (Back closes it);
        // switching between cards replaces it, so Back never walks through every one.
        const push = how === "open" && !student;
        pushedCard.current = push || (pushedCard.current && next !== undefined);
        void navigate({
          to: "/students",
          search: { ...(group ? { group } : {}), ...(next ? { student: next } : {}) },
          replace: !push,
        });
      }}
    />
  );
}

export const Route = createLazyRoute("/app/students")({ component: StudentsRoute });
