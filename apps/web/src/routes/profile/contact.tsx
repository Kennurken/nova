import type { ReactNode } from "react";
import { useLocale } from "../../lib/i18n";

export function OutLink({ href, children }: { href: string; children: ReactNode }) {
  const { t } = useLocale();
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="inline-flex min-h-[32px] items-center rounded-sm font-medium text-signal underline underline-offset-4 [overflow-wrap:anywhere] touch:min-h-tap"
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
