import type { TextareaHTMLAttributes } from "react";
import { cx } from "../lib/cx";
import { controlClass, FieldFrame, type FieldProps } from "./Field";

export interface TextAreaProps
  extends
    FieldProps,
    Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id" | "className" | "required"> {}

/** Several lines of text. Grows with the text where the browser can, else scrolls. */
export function TextArea({
  label,
  hint,
  error,
  required,
  className,
  rows = 3,
  ...input
}: TextAreaProps) {
  return (
    <FieldFrame label={label} hint={hint} error={error} required={required} className={className}>
      {(control) => (
        <textarea
          {...input}
          {...control}
          rows={rows}
          className={cx(
            controlClass,
            // `controlClass` sets a one-line height: several lines need their own.
            "h-auto! resize-y py-8 leading-normal [field-sizing:content] min-h-[5.5rem]",
          )}
        />
      )}
    </FieldFrame>
  );
}
