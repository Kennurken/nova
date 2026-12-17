import { createLazyRoute, useNavigate } from "@tanstack/react-router";
import { isStudent } from "../../lib/roles";
import { useAuth } from "../../lib/useAuth";
import { Rating } from "./Rating";

function RatingRoute() {
  const { me } = useAuth();
  const navigate = useNavigate();
  return (
    <Rating
      initial={Route.useSearch()}
      studentId={me && isStudent(me.role) ? me.id : undefined}
      onSelectionChange={(search) => void navigate({ to: "/rating", search, replace: true })}
    />
  );
}

export const Route = createLazyRoute("/app/rating")({ component: RatingRoute });
