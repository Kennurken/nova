import type { ButtonHTMLAttributes, MouseEvent, Ref } from "react";
import { cx } from "../lib/cx";
import { useT } from "../lib/i18n";
import { SpinnerIcon } from "./icons";

export type ButtonVariant = "primary" | "secondary" | "quiet";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  /** Shows a spinner, keeps the width and focus, ignores clicks. */
  loading?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

const variants: Record<ButtonVariant, string> = {
  primary: "bg-signal text-on-signal hover:bg-signal-hover disabled:bg-muted disabled:text-sub",
  secondary:
    "bg-surface text-ink inset-ring inset-ring-line-strong hover:bg-paper disabled:bg-muted disabled:text-sub disabled:inset-ring-0",
  quiet:
    "bg-transparent text-signal hover:bg-signal-tint disabled:bg-transparent disabled:text-sub",
};

/** One button scale: 40 px with a mouse, 44 px on touch screens. */
export const buttonClass = (variant: ButtonVariant = "primary", className?: string) =>
  cx(
    "relative inline-flex max-w-full items-center justify-center gap-8 rounded-md px-16 py-8",
    "min-h-control touch:min-h-tap text-body font-semibold text-balance text-center",
    // Hover 180 ms, press 120 ms (FE1.4, LND-054).
    "transition-[background-color,color,scale] duration-state select-none active:scale-97 active:duration-press",
    "disabled:cursor-not-allowed disabled:active:scale-100",
    variants[variant],
    className,
  );

export function Button({
  variant = "primary",
  loading = false,
  type = "button",
  className,
  onClick,
  children,
  ...rest
}: ButtonProps) {
  const t = useT();
  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (loading) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };

  return (
    <button
      {...rest}
      type={type}
      aria-busy={loading || undefined}
      aria-disabled={loading || undefined}
      onClick={handleClick}
      className={buttonClass(variant, cx(loading && "cursor-progress active:scale-100", className))}
    >
      <span className={cx("inline-flex items-center gap-8", loading && "opacity-0")}>
        {children}
      </span>
      {loading ? (
        <span className="absolute inset-0 grid place-items-center">
          <SpinnerIcon className="animate-spin" />
          <span className="sr-only">{t("state.loading")}</span>
        </span>
      ) : null}
    </button>
  );
}
