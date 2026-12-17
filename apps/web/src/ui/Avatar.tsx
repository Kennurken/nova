import { cx } from "../lib/cx";
import { useT } from "../lib/i18n";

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
  className,
}: {
  name: string;
  photo: string | null;
  className?: string;
}) {
  const t = useT();
  const box = cx("aspect-square shrink-0 rounded-lg", className);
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
