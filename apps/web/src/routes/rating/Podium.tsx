import type { RatingEntry } from "@nova/api-client";
import { useLayoutEffect, useRef } from "react";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { animate } from "../../lib/motion";
import { themeArt } from "../../lib/themeArt";
import { PlacedAvatar } from "./PlacedAvatar";
import { oneDecimal, StudentName } from "./parts";

/** Where a step stands (the second place is left of the first), how tall and what it is made of. */
const STEPS = {
  1: { box: "order-2", step: "h-[132px] stack:h-[168px] bg-grad-hero", sub: "text-on-grad-sub" },
  2: { box: "order-1", step: "h-[100px] stack:h-[132px] bg-plate", sub: "text-plate-sub" },
  3: { box: "order-3", step: "h-[76px] stack:h-[100px] bg-plate", sub: "text-plate-sub" },
} as const;
type Step = keyof typeof STEPS;
const PLACES: readonly Step[] = [1, 2, 3];

/** The steps rise third, second, first: one wave that ends on the winner. */
const RISE_STEP_MS = 60;
/** The award lands on the avatar when its step has nearly stopped. */
const AWARD_DELAY_MS = 180;

/**
 * Places one to three as steps of different height, the person standing on theirs. Equal
 * averages share a step, and then the next one is missing. The markup goes 1, 2, 3.
 */
export function Podium({
  entries,
  me,
  rise,
}: {
  entries: readonly RatingEntry[];
  me: string | undefined;
  /** Play the entrance. Only the first rating of a visit does, not every change of group. */
  rise: boolean;
}) {
  const { t, locale } = useLocale();
  const list = useRef<HTMLOListElement>(null);
  const playing = useRef(rise);
  useLayoutEffect(() => {
    if (!playing.current || !list.current) return;
    const runs = [...list.current.children].map((step, i) =>
      animate(
        step,
        [
          { opacity: 0, translate: "0 32px" },
          { opacity: 1, translate: "0 0" },
        ],
        { duration: "enter", delay: (PLACES.length - 1 - i) * RISE_STEP_MS },
      ),
    );
    const awards = [...list.current.querySelectorAll("[data-award]")].map((award) =>
      animate(
        award,
        [
          { opacity: 0, translate: "0 -14px", scale: "1.25" },
          { opacity: 1, translate: "0 0", scale: "1" },
        ],
        { duration: "enter", delay: (PLACES.length - 1) * RISE_STEP_MS + AWARD_DELAY_MS },
      ),
    );
    return () => [...runs, ...awards].forEach((run) => run?.cancel());
  }, []);

  return (
    <ol
      ref={list}
      aria-label={t("rating.podium")}
      className="-mx-8 grid max-w-[44rem] grid-cols-3 pt-12 items-end gap-x-6 stack:mx-0 stack:gap-x-12"
    >
      {PLACES.map((place) => {
        const people = entries.filter((entry) => entry.place === place);
        const average = people[0]?.average;
        if (average === undefined || average === null) return null;
        const { box, step, sub } = STEPS[place];
        // A shared step belongs to nobody, so it stays plain.
        const art = people.length === 1 ? themeArt(people[0]?.theme) : null;
        return (
          <li key={place} className={cx("grid min-w-0 gap-10", box)}>
            <ul className="grid gap-12">
              {people.map((person) => (
                <li
                  key={person.student_id}
                  className="relative grid justify-items-center gap-6 text-center"
                >
                  <PlacedAvatar
                    entry={person}
                    className={place === 1 ? "w-[72px] stack:w-[88px]" : "w-[56px] stack:w-[72px]"}
                  />
                  <StudentName
                    entry={person}
                    me={me}
                    className="justify-center text-small stack:text-body"
                  />
                </li>
              ))}
            </ul>
            <div
              data-testid={`step-${place}`}
              style={art ?? undefined}
              className={cx(
                "grid content-start justify-items-center gap-4 rounded-t-lg pt-12 text-on-plate",
                step,
              )}
            >
              <span className="text-room-plate font-extrabold tabular-nums stack:text-room-plate-large">
                <span aria-hidden="true">{place}</span>
                <span className="sr-only">{t("rating.place", { place })}</span>
              </span>
              <span
                className={cx(
                  "text-small tabular-nums stack:text-body",
                  art ? "text-on-grad" : sub,
                )}
              >
                <span className="sr-only">{t("homeStudent.average")}: </span>
                {oneDecimal(average, locale)}
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
