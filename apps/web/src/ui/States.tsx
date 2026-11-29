import type { ReactNode } from "react";
import { cx } from "../lib/cx";
import { useT } from "../lib/i18n";
import { Button } from "./Button";
import { AlertIcon, SpinnerIcon } from "./icons";

/** A grey block in the shape of the content that is still loading. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cx("block rounded-sm bg-muted animate-pulse", className)} />
  );
}

export interface LoadingStateProps {
  /** Visible label; defaults to "Loading…". */
  label?: ReactNode;
  className?: string;
}

/** Spinner with text, announced politely to screen readers. */
export function LoadingState({ label, className }: LoadingStateProps) {
  const t = useT();
  return (
    <div role="status" className={cx("flex items-center gap-10 p-24 text-sub", className)}>
      <SpinnerIcon className="shrink-0 animate-spin text-signal" />
      <span>{label ?? t("state.loading")}</span>
    </div>
  );
}

export interface EmptyStateProps {
  title: ReactNode;
  text?: ReactNode;
  /** The one action that fills the empty place. */
  action?: ReactNode;
  className?: string;
}

/** Nothing to show yet: what is missing and how to fill it. */
export function EmptyState({ title, text, action, className }: EmptyStateProps) {
  return (
    <div className={cx("grid justify-items-start gap-8 p-24", className)}>
      <p className="text-section-title font-bold">{title}</p>
      {text ? <p className="max-w-measure text-sub">{text}</p> : null}
      {action ? <div className="mt-8">{action}</div> : null}
    </div>
  );
}

export interface ErrorStateProps {
  title?: ReactNode;
  /** What went wrong and how to fix it. */
  text?: ReactNode;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
}

/** Loading failed: a shape, a title and a retry button, never colour alone. */
export function ErrorState({ title, text, onRetry, retrying = false, className }: ErrorStateProps) {
  const t = useT();
  return (
    <div role="alert" className={cx("grid justify-items-start gap-8 p-24", className)}>
      <p className="flex items-start gap-8 text-section-title font-bold text-busy">
        <span className="flex h-lh shrink-0 items-center">
          <AlertIcon />
        </span>
        <span>{title ?? t("state.errorTitle")}</span>
      </p>
      <p className="max-w-measure text-sub">{text ?? t("error.generic")}</p>
      {onRetry ? (
        <Button variant="secondary" className="mt-8" loading={retrying} onClick={onRetry}>
          {t("action.retry")}
        </Button>
      ) : null}
    </div>
  );
}
