import { useLocale } from "../../lib/i18n";

const NEXT = ["reply", "call", "pilot"] as const;

/** "What happens next" beside the pilot form (A08): the three steps after sending. */
export function PilotNext() {
  const { t } = useLocale();
  return (
    <aside
      aria-labelledby="pilot-next-title"
      className="grid content-start gap-20 rounded-lg bg-surface p-24 inset-ring inset-ring-line"
    >
      <h3 id="pilot-next-title" className="text-lead font-bold">
        {t("landing.pilot.next.title")}
      </h3>
      <ol className="grid gap-20">
        {NEXT.map((key, index) => (
          <li key={key} className="grid grid-cols-[24px_minmax(0,1fr)] gap-x-12 gap-y-4">
            <span
              aria-hidden="true"
              className="grid size-24 place-items-center rounded-sm bg-muted text-small font-bold tabular-nums"
            >
              {index + 1}
            </span>
            <p className="font-semibold">{t(`landing.pilot.next.steps.${key}.title`)}</p>
            <p className="col-start-2 text-small text-sub">
              {t(`landing.pilot.next.steps.${key}.text`)}
            </p>
          </li>
        ))}
      </ol>
    </aside>
  );
}
