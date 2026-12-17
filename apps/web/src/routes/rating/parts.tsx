import type { RatingEntry } from "@nova/api-client";
import { Link } from "@tanstack/react-router";
import { cx } from "../../lib/cx";
import { useT } from "../../lib/i18n";
import { AlertIcon } from "../../ui/icons";

export const oneDecimal = (value: number, locale: string) =>
  value.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** A name that opens the profile. The nearest `relative` parent is the whole target. */
export function StudentName({
  entry,
  me,
  className,
}: {
  entry: Pick<RatingEntry, "student_id" | "full_name">;
  me?: string | undefined;
  className?: string;
}) {
  const t = useT();
  return (
    <span
      className={cx(
        "inline-flex min-w-0 flex-wrap items-center gap-x-8 gap-y-4 [overflow-wrap:anywhere]",
        className,
      )}
    >
      <Link
        to="/students/$studentId"
        params={{ studentId: entry.student_id }}
        className="rounded-sm font-semibold text-ink underline-offset-4 after:absolute after:inset-0 hover:underline"
      >
        {entry.full_name}
      </Link>
      {entry.student_id === me ? (
        <span className="rounded-sm bg-signal-tint px-6 py-2 text-small whitespace-nowrap text-signal">
          {t("students.mates.you")}
        </span>
      ) : null}
    </span>
  );
}

/** The red mark of an average below the line: an icon and the word, never colour alone. */
export function AttentionMark() {
  const t = useT();
  return (
    <span className="inline-flex items-center gap-4 rounded-sm border border-busy px-6 py-2 text-small font-semibold text-busy">
      <AlertIcon />
      {t("rating.attention")}
    </span>
  );
}
