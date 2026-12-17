import { ApiError, type ProfileOut } from "@nova/api-client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { profilesApi } from "../../lib/authStore";
import { useLocale } from "../../lib/i18n";
import { PageHeader } from "../../ui/PageHeader";
import { ProfileSkeleton } from "../../ui/PageSkeletons";
import { EmptyState, ErrorState } from "../../ui/States";
import { toast } from "../../ui/Toast";
import { ProfileForm } from "./ProfileForm";
import { ProfileView } from "./ProfileView";

const noop = () => {};

/**
 * `/students/<id>` (DF5): a student's page. One's own page also shows the hidden contacts
 * and turns into the form in place. Mount it anew for another student (`key`).
 */
export function Profile({
  studentId,
  own,
  back,
  onDirty = noop,
}: {
  studentId: string;
  own: boolean;
  /** The link to the list, above the page. */
  back?: ReactNode;
  onDirty?: (dirty: boolean) => void;
}) {
  const { t, locale } = useLocale();
  const [profile, setProfile] = useState<ProfileOut | null>(null);
  const [problem, setProblem] = useState<"missing" | "failed" | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    profilesApi.get(studentId).then(
      (found) => {
        if (!cancelled) setProfile(found);
      },
      (error: unknown) => {
        if (cancelled) return;
        // 422: the address holds something that is not an id at all.
        const missing = error instanceof ApiError && [404, 422].includes(error.status);
        setProblem(missing ? "missing" : "failed");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [studentId, attempt, locale]);

  // Opening and closing the form replaces the page: focus follows to its heading.
  const page = useRef<HTMLDivElement>(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current === editing) return;
    wasEditing.current = editing;
    const heading = page.current?.querySelector<HTMLElement>("h1");
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    if (typeof window.scrollTo === "function") window.scrollTo(0, 0);
  }, [editing]);

  if (!profile && problem) {
    return (
      <>
        {back}
        <PageHeader
          title={t(problem === "missing" ? "profile.missingTitle" : "profile.loadError")}
        />
        {problem === "missing" ? (
          <EmptyState title={t("profile.missingText")} />
        ) : (
          <ErrorState
            title={t("profile.loadError")}
            onRetry={() => {
              setProblem(null);
              setAttempt((n) => n + 1);
            }}
          />
        )}
      </>
    );
  }
  if (!profile) return <ProfileSkeleton />;

  return (
    <div ref={page}>
      {editing ? (
        <ProfileForm
          profile={profile}
          onPhoto={(photo) => setProfile((now) => now && { ...now, photo })}
          onSaved={(saved) => {
            setProfile(saved);
            setEditing(false);
            toast(t("profile.saved"), { key: "profile" });
          }}
          onCancel={() => setEditing(false)}
          onDirty={onDirty}
        />
      ) : (
        <>
          {back}
          <ProfileView profile={profile} own={own} onEdit={() => setEditing(true)} />
        </>
      )}
    </div>
  );
}
