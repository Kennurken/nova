import type { ReactNode } from "react";
import { AlertIcon } from "../../ui/icons";

/** A step-level error, not tied to one field: the API never says which part was wrong. */
export function FormError({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="flex items-start gap-6 text-small font-medium text-busy">
      <span className="flex h-lh shrink-0 items-center">
        <AlertIcon />
      </span>
      <span>{children}</span>
    </p>
  );
}
