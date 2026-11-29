import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import { cx } from "../lib/cx";

export interface CheckboxProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "id" | "className"
> {
  label: ReactNode;
  hint?: ReactNode;
  className?: string;
}

/** Native checkbox; box and label share one row that is 44 px tall on touch. */
export function Checkbox({ label, hint, className, disabled, ...input }: CheckboxProps) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div className={cx("grid grid-cols-[auto_minmax(0,1fr)] gap-x-10", className)}>
      <label
        htmlFor={id}
        className={cx(
          "col-span-2 grid min-h-control touch:min-h-tap grid-cols-subgrid items-center",
          disabled ? "cursor-not-allowed text-sub" : "cursor-pointer text-ink",
        )}
      >
        <input
          {...input}
          id={id}
          type="checkbox"
          disabled={disabled}
          aria-describedby={hintId}
          className="size-16 cursor-[inherit] accent-signal"
        />
        <span className="py-8">{label}</span>
      </label>
      {hint ? (
        <p id={hintId} className="col-start-2 text-small text-sub">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
