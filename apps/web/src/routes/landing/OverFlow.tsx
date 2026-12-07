import { Fragment } from "react";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { ChevronDownIcon } from "../../ui/icons";

const FLOW = ["excel", "nova", "export"] as const;

/**
 * "On top of Platonus" (A07): where the data comes from and where the grade sheet goes,
 * three blocks in a line. The export is marked "later": it waits for the pilot's format.
 */
export function OverFlow() {
  const { t } = useLocale();
  return (
    <ol
      aria-label={t("landing.over.flowLabel")}
      className="grid items-stretch gap-8 stack:grid-cols-[1fr_auto_1fr_auto_1fr] stack:gap-16"
    >
      {FLOW.map((key, index) => (
        <Fragment key={key}>
          {index > 0 ? (
            <li aria-hidden="true" className="grid place-items-center text-sub">
              <ChevronDownIcon className="size-20 stack:-rotate-90" />
            </li>
          ) : null}
          <li
            className={cx(
              "grid content-start gap-8 rounded-lg p-20",
              key === "nova" ? "bg-plate text-on-plate" : "bg-paper inset-ring inset-ring-line",
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-8">
              <h3 className="text-lead font-bold">{t(`landing.over.flow.${key}.title`)}</h3>
              {key === "export" ? (
                <span className="rounded-sm bg-muted px-6 py-2 text-small font-semibold text-sub">
                  {t("landing.roles.status.later")}
                </span>
              ) : null}
            </div>
            <p className={key === "nova" ? "text-plate-sub" : "text-sub"}>
              {t(`landing.over.flow.${key}.text`)}
            </p>
          </li>
        </Fragment>
      ))}
    </ol>
  );
}
