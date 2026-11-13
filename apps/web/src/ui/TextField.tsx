import type { InputHTMLAttributes } from "react";
import { cx } from "../lib/cx";
import { controlClass, FieldFrame, type FieldProps } from "./Field";

export interface TextFieldProps
  extends FieldProps, Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "className" | "required"> {
  inputClassName?: string;
}

export function TextField({
  label,
  hint,
  error,
  required,
  className,
  inputClassName,
  type = "text",
  spellCheck,
  ...input
}: TextFieldProps) {
  return (
    <FieldFrame label={label} hint={hint} error={error} required={required} className={className}>
      {(control) => (
        <input
          {...input}
          {...control}
          type={type}
          // Addresses and codes are not words: no red squiggles.
          spellCheck={spellCheck ?? (type === "email" || type === "url" ? false : undefined)}
          className={cx(controlClass, inputClassName)}
        />
      )}
    </FieldFrame>
  );
}
