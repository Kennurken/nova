import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { RoomPlate } from "../../ui/RoomPlate";

const STEPS = ["1", "2", "3"] as const;

/**
 * "How it works" (A04): three steps as plates on one corridor wall. A line runs from
 * each plate to the next (down on phones, across from 900 px), because the steps are a
 * real sequence, which is the one place a numbered plate belongs.
 */
export function HowSteps() {
  const { t } = useLocale();
  return (
    <ol className="grid gap-32 stack:grid-cols-3 stack:gap-48">
      {STEPS.map((key, index) => (
        <li
          key={key}
          className="relative grid grid-cols-[var(--spacing-plate)_minmax(0,1fr)] gap-x-16 gap-y-12 stack:grid-cols-1"
        >
          {index < STEPS.length - 1 ? (
            <span
              aria-hidden="true"
              className={cx(
                "absolute bg-line-strong",
                // Phones: from this plate's centre down to the next one.
                "top-[19px] left-[calc(var(--spacing-plate)/2-1.5px)] h-[calc(100%+32px)] w-[3px]",
                // Desktop: from this plate's centre across to the next one.
                "stack:top-[17.5px] stack:left-[calc(var(--spacing-plate)/2)] stack:h-[3px] stack:w-[calc(100%+48px)]",
              )}
            />
          ) : null}
          <RoomPlate
            number={key}
            className="relative self-start justify-self-start transition-shadow duration-state hover:shadow-glow"
          />
          <div className="grid content-start gap-6">
            <h3 className="text-lead font-bold">{t(`landing.how.steps.${key}.title`)}</h3>
            <p className="max-w-[30rem] text-sub">{t(`landing.how.steps.${key}.text`)}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
