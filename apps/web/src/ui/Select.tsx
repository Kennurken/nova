import type { SelectHTMLAttributes } from "react";
import { cx } from "../lib/cx";
import { useT } from "../lib/i18n";
import { controlClass, FieldFrame, type FieldProps } from "./Field";
import { ChevronDownIcon } from "./icons";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps
  extends
    FieldProps,
    Omit<SelectHTMLAttributes<HTMLSelectElement>, "id" | "className" | "required" | "children"> {
  options: readonly SelectOption[];
  /** Text of the empty first option. Defaults to "Choose…". Pass `false` for none. */
  placeholder?: string | false;
}

/** Native select: keyboard, screen readers and mobile pickers work out of the box. */
export function Select({
  label,
  hint,
  error,
  required,
  className,
  options,
  placeholder,
  ...select
}: SelectProps) {
  const t = useT();
  const empty = placeholder === false ? null : (placeholder ?? t("field.choose"));

  return (
    <FieldFrame label={label} hint={hint} error={error} required={required} className={className}>
      {(control) => (
        <div className="relative">
          <select {...select} {...control} className={cx(controlClass, "appearance-none pr-32")}>
            {empty !== null ? (
              <option value="" disabled={required}>
                {empty}
              </option>
            ) : null}
            {options.map((option) => (
              <option key={option.value} value={option.value} disabled={option.disabled}>
                {option.label}
              </option>
            ))}
          </select>
          <ChevronDownIcon className="pointer-events-none absolute top-1/2 right-12 -translate-y-1/2 text-sub" />
        </div>
      )}
    </FieldFrame>
  );
}
