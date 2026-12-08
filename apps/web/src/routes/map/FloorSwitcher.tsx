import "./plan.css";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";

/**
 * Floors as a segmented control whose highlight slides between them (FE8): one press,
 * one move, 240 ms `ease-out` on `transform` only. All buttons share one width, so
 * the highlight never stretches. Reduced motion: it jumps.
 */
export function FloorSwitcher({
  floors,
  value,
  onChange,
}: {
  floors: readonly number[];
  value: number;
  onChange: (floor: number) => void;
}) {
  const { t } = useLocale();
  const index = Math.max(0, floors.indexOf(value));
  return (
    <div
      role="group"
      aria-label={t("map.floor")}
      className="relative inline-grid grid-flow-col auto-cols-[var(--spacing-control)] rounded-lg bg-muted p-4 touch:auto-cols-[var(--spacing-tap)]"
    >
      <span
        aria-hidden="true"
        className="absolute top-4 bottom-4 left-4 w-control rounded-md bg-grad-strong shadow-glow transition-transform duration-enter ease-out touch:w-tap motion-reduce:transition-none"
        style={{ transform: `translateX(${index * 100}%)` }}
      />
      {floors.map((floor) => {
        const pressed = floor === value;
        return (
          <button
            key={floor}
            type="button"
            aria-pressed={pressed}
            aria-label={`${t("map.floor")} ${floor}`}
            onClick={() => onChange(floor)}
            className={cx(
              "relative z-10 min-h-control touch:min-h-tap rounded-md text-body font-bold tabular-nums transition-[color,transform] duration-state",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal active:scale-[0.94]",
              pressed ? "text-on-signal" : "text-ink hover:text-signal",
            )}
          >
            {floor}
          </button>
        );
      })}
    </div>
  );
}
