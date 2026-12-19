import { cx } from "../lib/cx";
import { useT } from "../lib/i18n";

/** The four frames the shop sells (DF7), worst to best; `null` draws no ring at all. */
export type AvatarRing = "simple" | "silver" | "gold" | "neon";

const RING_CLASS: Record<AvatarRing, string> = {
  simple: "ring-1 ring-line-strong",
  // Metals: a bright band inside a thin dark edge, so it shows on a light and a dark page.
  silver: "shadow-[0_0_0_3px_var(--color-silver),0_0_0_4px_var(--color-silver-edge)]",
  gold: "shadow-[0_0_0_3px_var(--color-gold),0_0_0_4px_var(--color-gold-edge)]",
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
        "@container grid place-items-center bg-plate font-extrabold text-on-plate",
      )}
    >
      {/* Sized by the plate: 26 px on the 72 px one, readable on the 40 px one of a list. */}
      <span className="text-[36cqw] leading-none tracking-[-0.02em]">{initialsOf(name)}</span>
    </span>
  );
}
