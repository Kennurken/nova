import type { GradeEventOut, GradeHistory } from "@zofu/api-client";
import { useEffect, useState } from "react";
import { gradesApi } from "../../lib/authStore";
import { useLocale } from "../../lib/i18n";
import { Panel } from "../../ui/Panel";
import { AlertIcon, CheckIcon } from "../../ui/icons";
import { ErrorState, LoadingState } from "../../ui/States";

export interface GradeHistoryPanelProps {
  gradeId: string;
  studentName: string;
  dateLabel: string;
  onClose: () => void;
}

function EventRow({ event, index }: { event: GradeEventOut; index: number }) {
  const { t, locale } = useLocale();
  const actor = event.actor_name ?? t(`role.${event.actor_role}` as const);
  const action =
    index === 0
      ? t("grades.history.setTo", { points: event.new_points })
      : t("grades.history.changedTo", {
          points: event.new_points,
          previous: event.old_points ?? "—",
        });
  const when = new Date(event.occurred_at).toLocaleString(locale, {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <li className="grid gap-2 border-b border-line py-8 last:border-0">
      <p className="text-small">
        <span className="font-medium text-ink">{actor}</span> {action}
      </p>
      <p className="text-small text-sub">
        {when} ·{" "}
        {event.reason
          ? t("grades.history.reason", { reason: event.reason })
          : t("grades.history.noReason")}
      </p>
    </li>
  );
}

/** Reveals one grade's audit trail: who changed it, when, why, and whether the chain holds. */
export function GradeHistoryPanel({
  gradeId,
  studentName,
  dateLabel,
  onClose,
}: GradeHistoryPanelProps) {
  const { t } = useLocale();
  const [history, setHistory] = useState<GradeHistory | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(false);
      try {
        const result = await gradesApi.history(gradeId);
        if (!cancelled) setHistory(result);
      } catch {
        if (!cancelled) setError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [gradeId]);

  return (
    <Panel
      title={t("grades.history.title", { name: studentName, date: dateLabel })}
      action={
        <button
          type="button"
          onClick={onClose}
          className="text-small font-medium text-signal hover:underline"
        >
          {t("grades.history.close")}
        </button>
      }
      padded
    >
      {loading ? (
        <LoadingState />
      ) : error || !history ? (
        <ErrorState />
      ) : (
        <>
          <p className="mb-8 flex items-center gap-6 text-small font-medium">
            {history.intact ? (
              <>
                <span className="text-sub">
                  <CheckIcon />
                </span>
                {t("grades.history.intact")}
              </>
            ) : (
              <>
                <span className="text-busy">
                  <AlertIcon />
                </span>
                <span className="text-busy">{t("grades.history.broken")}</span>
              </>
            )}
          </p>
          <ol>
            {history.events.map((event, index) => (
              <EventRow key={event.seq} event={event} index={index} />
            ))}
          </ol>
        </>
      )}
    </Panel>
  );
}
