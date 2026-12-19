import type { ReactNode } from "react";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";

export function OutLink({
  href,
  onGrad = false,
  children,
}: {
  href: string;
  /** On a gradient the link takes the colour of its text: the signal blue would not show. */
  onGrad?: boolean;
  children: ReactNode;
}) {
  const { t } = useLocale();
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className={cx(
        "inline-flex min-h-[32px] items-center rounded-sm font-medium underline underline-offset-4 [overflow-wrap:anywhere] touch:min-h-tap",
        onGrad ? "text-on-grad" : "text-signal",
      )}
    >
      {children}
      <span className="sr-only">, {t("profile.newTab")}</span>
    </a>
  );
}

/** "77001234567" → "+7 700 123 45 67"; other countries stay one row of digits. */
export function shownContact(service: string, value: string): string {
  if (service === "telegram") return `@${value}`;
  if (service !== "whatsapp") return value;
  const local = /^7(\d{3})(\d{3})(\d{2})(\d{2})$/.exec(value);
  return local ? `+7 ${local.slice(1).join(" ")}` : `+${value}`;
}
