import type { GradeEventOut, GradeHistory } from "@nova/api-client";
import { useEffect, useId, useRef, useState } from "react";
import { gradesApi } from "../../lib/authStore";
import { useLocale } from "../../lib/i18n";
import { animate } from "../../lib/motion";
import { AlertIcon, CheckIcon } from "../../ui/icons";
import { ErrorState, Skeleton } from "../../ui/States";
import { ChainDrillBlock } from "./ChainDrillBlock";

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

/**
 * One grade's audit trail in a sheet from the right (FE5): who changed it, when, why,
 * and whether the chain holds. A modal `<dialog>`, so focus stays inside and Escape
 * closes it; it slides in over 240 ms and leaves faster, in 160 ms. The journal puts
 * focus back on the cell it came from.
 */
/** Two entries of the history while it loads: who and what, then when and why. */
function HistorySkeleton() {
  const { t } = useLocale();
  return (
    <div aria-busy="true">
      <span role="status" className="sr-only">
        {t("state.loading")}
      </span>
      <ul aria-hidden="true" className="grid">
        {["w-3/4", "w-2/3"].map((width) => (
          <li key={width} className="grid gap-6 border-b border-line py-8 last:border-0">
            <Skeleton className={`h-16 ${width}`} />
            <Skeleton className="h-12 w-1/2" />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function GradeHistoryPanel({
  gradeId,
  studentName,
  dateLabel,
  onClose,
}: GradeHistoryPanelProps) {
  const { t } = useLocale();
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement | null>(null);
  const closing = useRef(false);
  const [history, setHistory] = useState<GradeHistory | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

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
  }, [gradeId, attempt]);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (typeof element.showModal === "function" && !element.open) element.showModal();
    else element.setAttribute("open", "");
    animate(
      element,
      [
        { transform: "translateX(100%)", opacity: 0 },
        { transform: "none", opacity: 1 },
      ],
      { duration: "enter", easing: "out" },
    );
    return () => {
      if (element.open && typeof element.close === "function") element.close();
    };
  }, []);

  function close() {
    const element = dialog.current;
    if (closing.current) return;
    closing.current = true;
    const exit = element
      ? animate(
          element,
          [
            { transform: "none", opacity: 1 },
            { transform: "translateX(100%)", opacity: 0 },
          ],
          { duration: "exit", easing: "out", fill: "forwards" },
        )
      : null;
    // Close the modal first: while it is open the page behind it is inert, and the
    // journal could not put focus back on the cell.
    const finish = () => {
      if (element?.open && typeof element.close === "function") element.close();
      onClose();
    };
    if (exit) exit.onfinish = finish;
    else finish();
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        // Escape: run the exit instead of vanishing.
        event.preventDefault();
        close();
      }}
      onClick={(event) => {
        // A click on the backdrop lands on the dialog itself.
        if (event.target === event.currentTarget) close();
      }}
      className="fixed top-safe right-0 bottom-auto left-auto m-0 h-page max-h-none w-[min(420px,100vw)] max-w-none overflow-y-auto border-l border-line bg-surface p-0 text-ink shadow-[-12px_0_32px_-16px_rgb(16_24_40/0.25)] backdrop:bg-ink/20"
    >
      <div className="grid gap-16 p-20">
        <div className="flex items-start justify-between gap-16">
          <h2 id={titleId} className="text-section-title font-bold text-pretty">
            {t("grades.history.title", { name: studentName, date: dateLabel })}
          </h2>
          <button
            type="button"
            onClick={close}
            className="-m-6 shrink-0 rounded-sm p-6 text-small font-medium text-signal hover:underline focus-visible:outline-2 focus-visible:outline-signal"
          >
            {t("grades.history.close")}
          </button>
        </div>
        {loading ? (
          <HistorySkeleton />
        ) : error || !history ? (
          <ErrorState onRetry={() => setAttempt((n) => n + 1)} />
        ) : (
          <>
            <GradeHistoryEvents history={history} />
            <ChainDrillBlock events={history.events} />
          </>
        )}
      </div>
    </dialog>
  );
}
