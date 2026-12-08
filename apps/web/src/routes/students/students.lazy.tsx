import { createLazyRoute, useNavigate } from "@tanstack/react-router";
import { Students } from "./Students";

function StudentsRoute() {
  const { group } = Route.useSearch();
  const navigate = useNavigate();
  return (
    <Students
      initialGroup={group}
      onGroupChange={(next) => {
        if (next === group) return;
        void navigate({ to: "/students", search: next ? { group: next } : {}, replace: true });
      }}
    />
  );
}

export const Route = createLazyRoute("/app/students")({ component: StudentsRoute });
