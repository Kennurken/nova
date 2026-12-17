import { createLazyRoute, Link, useBlocker } from "@tanstack/react-router";
import { useState } from "react";
import { useLocale } from "../../lib/i18n";
import { isStudent } from "../../lib/roles";
import { useAuth } from "../../lib/useAuth";
import { ChevronDownIcon } from "../../ui/icons";
import { Profile } from "./Profile";

function ProfileRoute() {
  const { t } = useLocale();
  const { me } = useAuth();
  const { studentId } = Route.useParams();
  const [dirty, setDirty] = useState(false);
  useBlocker({
    shouldBlockFn: () => dirty && !window.confirm(t("profile.leave")),
    enableBeforeUnload: () => dirty,
  });

  return (
    <Profile
      key={studentId}
      studentId={studentId}
      own={me?.id === studentId}
      onDirty={setDirty}
      back={
        <Link
          to="/students"
          className="mb-12 -ml-4 inline-flex min-h-control items-center rounded-sm px-4 text-small font-medium text-signal hover:underline touch:min-h-tap"
        >
          <ChevronDownIcon className="mr-4 rotate-90" />
          {t(isStudent(me?.role) ? "profile.back" : "profile.backStaff")}
        </Link>
      }
    />
  );
}

export const Route = createLazyRoute("/app/students/$studentId")({ component: ProfileRoute });
