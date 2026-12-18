import type { ChainAttack, ChainDrillOut, GradeEventOut } from "@nova/api-client";
import { ApiError } from "@nova/api-client";
import { useId, useState } from "react";
import { cx } from "../../lib/cx";
import { gradesApi, isDemo } from "../../lib/authStore";
import { useLocale, type Translate } from "../../lib/i18n";
import { useAuth } from "../../lib/useAuth";
import { Button } from "../../ui/Button";
import { Select } from "../../ui/Select";
import { AlertIcon, CheckIcon } from "../../ui/icons";

/** Rectorate and the university admin: the same server dependency as `verifyChain()`. */
function canDrill(role: string | undefined): boolean {
  return role === "rectorate" || role === "university_admin";
}

const ATTACKS: readonly ChainAttack[] = ["grade", "event", "event_rehash", "rewrite_tail"];

function eventWhen(occurredAt: string, locale: string): string {
  return new Date(occurredAt).toLocaleString(locale, {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function eventOptionLabel(t: Translate, locale: string, event: GradeEventOut): string {
  return t("grades.drill.eventOption", {
    seq: event.seq,
    date: eventWhen(event.occurred_at, locale),
    points: event.new_points,
  });
}

function DrillResult({ result }: { result: ChainDrillOut }) {
  const { t, locale } = useLocale();
  const num = (n: number) => n.toLocaleString(locale);
  return (
    <div className="grid gap-10 rounded-md border border-line p-12">
      <p
        className={cx(
          "flex items-center gap-6 text-small font-semibold",
          result.detected ? "text-free-text" : "text-busy",
        )}
      >
        {result.detected ? <CheckIcon /> : <AlertIcon />}
        {t(result.detected ? "grades.drill.detectedYes" : "grades.drill.detectedNo")}
      </p>
      {result.detected && result.caught_by ? (
        <p className="text-small text-sub">{t(`grades.drill.caughtBy.${result.caught_by}`)}</p>
      ) : null}
      <dl className="grid grid-cols-3 gap-x-12 gap-y-6 text-small">
        <div>
          <dt className="text-sub">{t("grades.drill.before")}</dt>
          <dd className="font-semibold tabular-nums text-ink">{num(result.points_before)}</dd>
        </div>
        <div>
          <dt className="text-sub">{t("grades.drill.after")}</dt>
          <dd className="font-semibold tabular-nums text-ink">{num(result.points_after)}</dd>
        </div>
        <div>
          <dt className="text-sub">{t("grades.drill.checked")}</dt>
          <dd className="font-semibold tabular-nums text-ink">{num(result.checked_events)}</dd>
        </div>
      </dl>
      {result.first_broken_seq !== null ? (
        <p className="text-small text-sub">
          {t("grades.drill.brokenAt", { seq: result.first_broken_seq })}
        </p>
      ) : null}
    </div>
  );
}

/**
 * DF11 "try to forge": forges a copy of this grade's chain from a chosen event and shows
 * which check catches it (`gradesApi.chainDrill`). Rectorate and the university admin
 * only — the same role check `AdminHome.tsx` already uses for `platform_admin`. Lives
 * here, not in `GradeHistoryEvents`, because that component is reused on the landing
 * with unauthenticated demo data (`routes/landing/Trust.tsx`).
 */
export function ChainDrillBlock({ events }: { events: readonly GradeEventOut[] }) {
  const { t, locale } = useLocale();
  const { me } = useAuth();
  const groupId = useId();
  const [seq, setSeq] = useState<number | "">(() => events.at(-1)?.seq ?? "");
  const [attack, setAttack] = useState<ChainAttack>("grade");
  const [result, setResult] = useState<ChainDrillOut | null>(null);
  const [errorKind, setErrorKind] = useState<"nothing_to_forge" | "generic" | null>(null);
  const [loading, setLoading] = useState(false);

  if (!canDrill(me?.role) || events.length === 0) return null;

  async function run() {
    if (seq === "") return;
    setLoading(true);
    setErrorKind(null);
    setResult(null);
    try {
      setResult(await gradesApi.chainDrill({ seq, attack }));
    } catch (error) {
      setErrorKind(
        error instanceof ApiError && error.code === "nothing_to_forge"
          ? "nothing_to_forge"
          : "generic",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mt-20 grid gap-12 border-t border-line pt-16">
      <div>
        <h3 className="text-table font-bold text-ink">{t("grades.drill.title")}</h3>
        <p className="mt-4 text-small text-sub">{t("grades.drill.lede")}</p>
      </div>
      {isDemo ? (
        <p className="rounded-md bg-paper p-12 text-small text-sub">{t("grades.drill.demoText")}</p>
      ) : (
        <>
          <Select
            label={t("grades.drill.eventLabel")}
            value={seq === "" ? "" : String(seq)}
            onChange={(event) => setSeq(Number(event.target.value))}
            options={events.map((event) => ({
              value: String(event.seq),
              label: eventOptionLabel(t, locale, event),
            }))}
            placeholder={false}
          />
          <fieldset className="grid gap-8">
            <legend className="text-table font-medium text-ink">
              {t("grades.drill.attackLabel")}
            </legend>
            <div className="grid gap-8">
              {ATTACKS.map((value) => {
                const inputId = `${groupId}-attack-${value}`;
                const hintId = `${inputId}-hint`;
                return (
                  <div
                    key={value}
                    className={cx(
                      "rounded-md border p-10 transition-colors duration-state",
                      attack === value ? "border-signal bg-signal-tint" : "border-line",
                    )}
                  >
                    <label htmlFor={inputId} className="flex cursor-pointer items-start gap-8">
                      <input
                        id={inputId}
                        type="radio"
                        name={`${groupId}-attack`}
                        value={value}
                        checked={attack === value}
                        onChange={() => setAttack(value)}
                        aria-describedby={hintId}
                        className="mt-4 shrink-0"
                      />
                      <span className="text-small font-semibold text-ink">
                        {t(`grades.drill.attack.${value}.label`)}
                      </span>
                    </label>
                    <p id={hintId} className="mt-2 pl-24 text-small text-sub">
                      {t(`grades.drill.attack.${value}.hint`)}
                    </p>
                  </div>
                );
              })}
            </div>
          </fieldset>
          <div>
            <Button onClick={() => void run()} loading={loading} disabled={seq === ""}>
              {t("grades.drill.submit")}
            </Button>
          </div>
          {errorKind ? (
            <p role="alert" className="rounded-md bg-paper p-12 text-small text-busy">
              {t(
                errorKind === "nothing_to_forge"
                  ? "grades.drill.errorNothingToForge"
                  : "grades.drill.errorGeneric",
              )}
            </p>
          ) : null}
          {result ? <DrillResult result={result} /> : null}
        </>
      )}
    </div>
  );
}
