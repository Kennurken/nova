import type { GradeBurst } from "@nova/api-client";
import { useLocale } from "../../../lib/i18n";
import { useAuth } from "../../../lib/useAuth";
import { Skeleton } from "../../../ui/States";
import { oneDecimal } from "../../rating/parts";
import { HomeBlock } from "../HomeBlock";
import { useHomeLoad } from "../useHomeLoad";

/** Rectorate and the university admin: the same `ChainVerifier` dependency as `IntegrityBlock`. */
function canSee(role: string | undefined): boolean {
  return role === "rectorate" || role === "university_admin";
}

function when(iso: string, locale: string): string {
  return new Date(iso).toLocaleString(locale, {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function Skeletons() {
  return (
    <div className="grid gap-12" aria-hidden="true">
      {[0, 1].map((i) => (
        <div key={i} className="grid gap-6 rounded-md border border-line p-12">
          <Skeleton className="h-16 w-1/2" />
          <Skeleton className="h-12 w-2/3" />
        </div>
      ))}
    </div>
  );
}

function BurstRow({ burst }: { burst: GradeBurst }) {
  const { t, locale } = useLocale();
  const num = (n: number) => n.toLocaleString(locale);
  const name = burst.actor_name ?? t(`role.${burst.actor_role}`);
  const sign = burst.avg_delta > 0 ? "+" : "";
  return (
    <li className="grid gap-8 rounded-md border border-line p-12">
      <p className="font-semibold text-ink">
        {t("homeAdmin.anomalies.by", { name, role: t(`role.${burst.actor_role}`) })}
      </p>
      <p className="text-small text-sub">
        {t("homeAdmin.anomalies.period", {
          started: when(burst.started_at, locale),
          ended: when(burst.ended_at, locale),
        })}
      </p>
      <dl className="grid grid-cols-2 gap-x-12 gap-y-6 text-small sm:grid-cols-4">
        <div>
          <dt className="text-sub">{t("homeAdmin.anomalies.changes")}</dt>
          <dd className="font-semibold tabular-nums text-ink">{num(burst.changes)}</dd>
        </div>
        <div>
          <dt className="text-sub">{t("homeAdmin.anomalies.students")}</dt>
          <dd className="font-semibold tabular-nums text-ink">{num(burst.students)}</dd>
        </div>
        <div>
          <dt className="text-sub">{t("homeAdmin.anomalies.groups")}</dt>
          <dd className="font-semibold tabular-nums text-ink">{num(burst.groups)}</dd>
        </div>
        <div>
          <dt className="text-sub">{t("homeAdmin.anomalies.avgDelta")}</dt>
          <dd className="font-semibold tabular-nums text-ink">
            {sign}
            {oneDecimal(burst.avg_delta, locale)}
          </dd>
        </div>
      </dl>
      <p className="text-small text-sub">
        {t("homeAdmin.anomalies.raisedLowered", {
          raised: num(burst.raised),
          lowered: num(burst.lowered),
        })}
      </p>
    </li>
  );
}

/**
 * DF11: 10+ corrections of grades already set, by one person, pauses no longer than 10
 * minutes, over the last 30 days (`gradesApi.anomalies()`). Rectorate and the university
 * admin only — the same server dependency as `IntegrityBlock`'s chain check, so it is
 * hidden outright for every other role (dean office, platform admin included), not
 * shown as a permission error. Hidden with nothing to report, too: an "all is fine" card
 * would compete with one that actually needs attention.
 */
export function AnomaliesBlock() {
  const { t } = useLocale();
  const { me } = useAuth();
  const allowed = canSee(me?.role);
  const load = useHomeLoad<GradeBurst[]>(
    (api) => (allowed ? api.grades.anomalies() : Promise.resolve([])),
    [allowed],
  );

  if (!allowed) return null;
  if (load.state === "ready" && (load.data?.length ?? 0) === 0) return null;

  return (
    <HomeBlock
      index={2}
      title={t("homeAdmin.anomalies.title")}
      state={load.state}
      onRetry={load.retry}
      skeleton={<Skeletons />}
      className="lg:col-span-12"
    >
      <ul className="grid gap-12">
        {load.data?.map((burst) => (
          <BurstRow key={`${burst.actor_id}-${burst.started_at}-${burst.seqs[0]}`} burst={burst} />
        ))}
      </ul>
    </HomeBlock>
  );
}
