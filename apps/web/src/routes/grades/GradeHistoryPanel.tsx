import type { GradeEventOut, GradeHistory } from "@nova/api-client";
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

/** First and last 6 hex digits: enough to see one entry's hash reappear as the next one's link. */
export function shortHash(hash: string): string {
  return hash.length > 14 ? `${hash.slice(0, 6)}…${hash.slice(-6)}` : hash;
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
      {event.hash && event.prev_hash ? (
        <p className="grid gap-2 text-small text-sub">
          <span>{t("grades.history.link", { seq: event.seq, prevSeq: event.seq - 1 })}</span>
          <span
            className="font-mono text-micro break-all text-ink"
            title={`${event.prev_hash} → ${event.hash}`}
          >
            <span className="sr-only">{t("grades.history.hashesLabel")}: </span>
            {t("grades.history.hashes", {
              prev: shortHash(event.prev_hash),
              hash: shortHash(event.hash),
            })}
          </span>
        </p>
      ) : null}
    </li>
  );
}

/** The chain verdict and the events, newest last. Also shown on the landing with demo data. */
export function GradeHistoryEvents({
  history,
}: {
  history: Pick<GradeHistory, "intact" | "events">;
}) {
  const { t } = useLocale();
  return (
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
        <GradeHistoryEvents history={history} />
      )}
    </Panel>
  );
}
