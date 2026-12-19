import type { GradeEventOut } from "@nova/api-client";
import { Link } from "@tanstack/react-router";
import { useLocale } from "../../lib/i18n";
import { GradeHistoryEvents } from "../grades/GradeHistoryPanel";

const TRUST = ["audit", "rls", "totp", "langs", "a11y"] as const;

/*
 * One grade from the demo university, as the journal shows it to the rectorate: set,
 * then corrected with a reason, the second entry linked to the first by its hash.
 * People and hashes are demo data (the hashes are real SHA-256 values, of nothing).
 */
const HASHES = [
  "d180da88c0cca3399c3620878cb3af0ebd97fa7aa21434f4a9c0cf241a863416",
  "ea9b66292067cfd70c6541abf2d4ddad3f2c8802c9e4fb74496966f244afc90c",
  "a8762374b4e004e743d96c2c41e7ae25c0324a3473bc0d8ce4c98f64575a01cb",
] as const;

function exampleEvents(reason: string): GradeEventOut[] {
  const base = {
    actor_id: "demo-teacher",
    actor_name: "Абенов Ерлан",
    actor_role: "teacher" as const,
  };
  return [
    {
      ...base,
      seq: 41,
      occurred_at: "2026-12-01T11:52:00+05:00",
      old_points: null,
      new_points: 70,
      reason: null,
      prev_hash: HASHES[0],
      hash: HASHES[1],
    },
    {
      ...base,
      seq: 42,
      occurred_at: "2026-12-03T15:08:00+05:00",
      old_points: 70,
      new_points: 85,
      reason,
      prev_hash: HASHES[1],
      hash: HASHES[2],
    },
  ];
}

/**
 * "Engineering you can check" (A06): the strongest argument shown, not described. The
 * real history component on one demo grade, the five guarantees beside it, and the way
 * to check them in the demo.
 */
export function Trust() {
  const { t } = useLocale();
  return (
    <div className="grid gap-32">
      <div className="grid items-start gap-32 stack:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] stack:gap-48">
        <figure className="grid gap-12">
          <figcaption className="text-small font-semibold text-sub">
            {t("landing.trust.exampleCaption")}
          </figcaption>
          <div className="grid gap-4 rounded-lg bg-surface p-20 inset-ring inset-ring-line transition-[translate,box-shadow] duration-state ease-out hover:-translate-y-[2px] hover:shadow-glow">
            <p className="text-section-title font-bold">
              {t("grades.history.title", { name: "Ахметова Асель", date: "01.12" })}
            </p>
            <GradeHistoryEvents
              history={{ intact: true, events: exampleEvents(t("landing.trust.exampleReason")) }}
            />
          </div>
        </figure>
        <ul className="grid gap-20">
          {TRUST.map((key) => (
            <li key={key} className="grid gap-4">
              <h3 className="font-semibold">{t(`landing.trust.items.${key}.title`)}</h3>
              <p className="text-small text-sub">{t(`landing.trust.items.${key}.text`)}</p>
            </li>
          ))}
        </ul>
      </div>
      <p className="grid gap-4 text-small">
        <Link
          to="/sign-in"
          className="justify-self-start font-semibold text-signal underline underline-offset-4"
        >
          {t("landing.trust.tryIt")}
        </Link>
        <span className="text-sub">{t("landing.hero.demoNote")}</span>
      </p>
    </div>
  );
}
