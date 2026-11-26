import { useId, type ReactNode } from "react";
import { cx } from "../lib/cx";
import { useT } from "../lib/i18n";
import { AlertIcon } from "./icons";

/** Shared look of text inputs and selects. */
export const controlClass = cx(
  "w-full min-w-0 rounded-md border border-field bg-surface px-12 text-ink",
  "h-control touch:h-tap touch:text-control placeholder:text-sub",
  "transition-[border-color,background-color]",
  "aria-invalid:border-busy",
  "disabled:cursor-not-allowed disabled:bg-muted disabled:text-sub",
);

export interface FieldProps {
  label: ReactNode;
  hint?: ReactNode | undefined;
  error?: ReactNode | undefined;
  required?: boolean | undefined;
  className?: string | undefined;
}

interface FieldFrameProps extends FieldProps {
  children: (control: {
    id: string;
    "aria-describedby": string | undefined;
    "aria-invalid": true | undefined;
    required: boolean | undefined;
  }) => ReactNode;
}

/** Label above, hint and error below, wired with `aria-describedby`. */
export function FieldFrame({ label, hint, error, required, className, children }: FieldFrameProps) {
  const t = useT();
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <div className={cx("grid min-w-0 content-start gap-6", className)}>
      <label htmlFor={id} className="text-table font-medium text-ink">
        {label}
        {required ? <span className="font-normal text-sub"> ({t("field.required")})</span> : null}
      </label>
      {children({
        id,
        "aria-describedby": describedBy,
        "aria-invalid": error ? true : undefined,
        required: required || undefined,
      })}
      {hint ? (
        <p id={hintId} className="text-small text-sub">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="flex items-start gap-6 text-small font-medium text-busy">
          <span className="flex h-lh shrink-0 items-center">
            <AlertIcon />
          </span>
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}
