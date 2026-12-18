import { cx } from "../lib/cx";
import { useT } from "../lib/i18n";

/** The four frames the shop sells (DF7), worst to best; `null` draws no ring at all. */
export type AvatarRing = "simple" | "silver" | "gold" | "neon";

const RING_CLASS: Record<AvatarRing, string> = {
  simple: "ring-1 ring-line-strong",
  silver: "ring-2 ring-field",
  gold: "ring-2 ring-signal",
  // The only token pair cleared for a glow (docs/design/README.md, "Токены варианта A").
  neon: "ring-2 ring-signal shadow-glow",
};

/** "Ахметова Асель Маратовна" → "АА": the surname and the first name. */
export function initialsOf(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => [...word][0] ?? "")
    .join("")
    .toUpperCase();
}

/**
 * A person as a door plate: the photo, or the initials on the same graphite plate that
 * carries room numbers. The initials are decoration, the name always stands beside.
 */
export function Avatar({
  name,
  photo,
  ring = null,
  className,
}: {
  name: string;
  photo: string | null;
  /** The worn frame (DF7), one of the shop's four tiers; `null` draws nothing extra. */
  ring?: AvatarRing | null;
  className?: string;
}) {
  const t = useT();
  const box = cx("aspect-square shrink-0 rounded-lg", ring && RING_CLASS[ring], className);
  if (photo) {
    return (
      <img
        src={photo}
        alt={t("profile.photoOf", { name })}
        width={320}
        height={320}
        className={cx(box, "h-auto object-cover outline outline-1 -outline-offset-1 outline-line")}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      translate="no"
      className={cx(
        box,
        "grid place-items-center bg-plate text-room-plate font-extrabold text-on-plate",
      )}
    >
      {initialsOf(name)}
    </span>
  );
}
