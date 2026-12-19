import type { RatingEntry } from "@nova/api-client";
import { cx } from "../../lib/cx";
import { Avatar } from "../../ui/Avatar";
import { frameRing } from "../shop/catalog";

/** Worn on the top right corner, tilted as a crown put on in a hurry. */
function Crown() {
  return (
    <svg
      data-award="1"
      viewBox="0 0 32 26"
      className="absolute -top-[26%] -right-[20%] w-[54%] rotate-[22deg] overflow-visible fill-gold stroke-gold-edge"
      strokeWidth="1.75"
      strokeLinejoin="round"
    >
      <path d="M4.5 20.5 2.5 8l7.5 5L16 3l6 10 7.5-5-2 12.5Z" />
      <path d="M4.5 20.5h23v3.5h-23Z" />
      <circle cx="2.5" cy="7" r="1.9" />
      <circle cx="16" cy="3" r="1.9" />
      <circle cx="29.5" cy="7" r="1.9" />
    </svg>
  );
}

const MEDALS = {
  2: { metal: "fill-silver stroke-silver-edge", number: "fill-silver-edge" },
  3: { metal: "fill-bronze stroke-bronze-edge", number: "fill-bronze-edge" },
} as const;

/** Pinned on the bottom right corner, worn like a medal. The number tells silver from bronze without colour. */
function Medal({ place }: { place: 2 | 3 }) {
  const { metal, number } = MEDALS[place];
  return (
    <svg
      data-award={place}
      viewBox="0 0 24 30"
      className="absolute -right-[12%] -bottom-[6%] w-[44%] overflow-visible"
      strokeWidth="1.5"
      strokeLinejoin="round"
    >
      <path d="M5 1h5l3 9H9Z" className="fill-signal stroke-paper" />
      <path d="M19 1h-5l-3 9h4Z" className="fill-signal stroke-paper" />
      <circle cx="12" cy="19" r="9.75" className={metal} />
      <text
        x="12"
        y="23.6"
        textAnchor="middle"
        fontSize="13"
        className={cx("font-extrabold", number)}
      >
        {place}
      </text>
    </svg>
  );
}

/**
 * The avatar of a rating row with the shop frame the student wears (DF7) and, on the
 * podium, the award of the place (DSN-114). The award is decoration: the place is said in
 * words beside, and it never depends on what was bought.
 */
export function PlacedAvatar({ entry, className }: { entry: RatingEntry; className: string }) {
  const { place } = entry;
  return (
    <span className={cx("relative block shrink-0", className)}>
      <Avatar
        name={entry.full_name ?? ""}
        photo={entry.photo}
        ring={frameRing(entry.frame ?? null)}
        className="w-full"
      />
      {entry.podium ? (
        <span aria-hidden="true">
          {place === 1 ? <Crown /> : place === 2 || place === 3 ? <Medal place={place} /> : null}
        </span>
      ) : null}
    </span>
  );
}
