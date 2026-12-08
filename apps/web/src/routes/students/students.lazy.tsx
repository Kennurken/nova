import { createLazyRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { useRef } from "react";
import { Students } from "./Students";

function StudentsRoute() {
  const { group, student } = Route.useSearch();
  const navigate = useNavigate();
  const router = useRouter();
  // True while the open card sits on a history entry this screen pushed: then the
  // card's own back button is the browser's Back, and the list returns as it was.
  const pushedCard = useRef(false);

  return (
    <Students
      initialGroup={group}
      student={student}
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
