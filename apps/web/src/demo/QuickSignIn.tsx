import { useId } from "react";
import { useLocale } from "../lib/i18n";
import { buttonClass } from "../ui/Button";
import { DEMO_PASSWORD, findAccount } from "./accounts";
import { useCountdown, useLiveCode } from "./DemoHint";

/** One account per role the presenter wants to show. */
const QUICK_LOGINS = ["c.kassymova", "t.abenov", "st.se241.01", "demo.admin"] as const;

export interface QuickSignInProps {
  login: string;
  onPick: (login: string, password: string) => void;
}

/** Demo build only: "Sign in as" role buttons that fill the login and the shared password. */
export function QuickSignIn({ login, onPick }: QuickSignInProps) {
  const { t } = useLocale();
  const labelId = useId();
  return (
    <div role="group" aria-labelledby={labelId} className="grid gap-8">
      <span id={labelId} className="text-table font-medium text-ink">
        <span className="mr-6 rounded-sm bg-signal-tint px-6 py-2 text-caption font-bold text-signal">
          {t("demo.badge")}
        </span>
        {t("demo.signInAs")}
      </span>
      {/* Four roles: a 2 x 2 grid, so no single button hangs on its own row. */}
      <div className="grid grid-cols-2 gap-8">
        {QUICK_LOGINS.flatMap((quick) => {
          const account = findAccount(quick);
          if (!account) return [];
          const active = login === quick;
          return (
            <button
              key={quick}
              type="button"
              aria-pressed={active}
              onClick={() => onPick(quick, DEMO_PASSWORD)}
              className={buttonClass(
                "secondary",
                "min-h-control px-12 py-4 text-small aria-pressed:bg-signal-tint aria-pressed:text-signal aria-pressed:inset-ring-signal",
              )}
            >
              {t(`role.${account.role}`)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const RING_RADIUS = 9;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

export interface DemoTotpCodeProps {
  login: string;
  onFill: (code: string) => void;
}

/** Live code of the account that is signing in, with a countdown ring (30 s window). */
export function DemoTotpCode({ login, onFill }: DemoTotpCodeProps) {
  const { t } = useLocale();
  const code = useLiveCode(login);
  const seconds = useCountdown();
  if (!code) return null;
  return (
    <div className="flex flex-wrap items-center gap-12 rounded-md border border-line bg-paper px-12 py-8 text-small text-sub">
      <span>{t("demo.codeFor")}</span>
      <code className="font-mono text-body font-bold tracking-wide text-ink tabular-nums">
        {code}
      </code>
      <svg
        viewBox="0 0 24 24"
        width="24"
        height="24"
        aria-hidden="true"
        className="-rotate-90 text-signal"
      >
        <circle
          cx="12"
          cy="12"
          r={RING_RADIUS}
          fill="none"
          stroke="currentColor"
          opacity="0.2"
          strokeWidth="3"
        />
        <circle
          cx="12"
          cy="12"
          r={RING_RADIUS}
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={RING_LENGTH}
          strokeDashoffset={RING_LENGTH * (1 - seconds / 30)}
          className="transition-[stroke-dashoffset] duration-[1000ms] ease-linear motion-reduce:transition-none"
        />
      </svg>
      <span className="sr-only">{t("demo.totp", { code, seconds })}</span>
      <button
        type="button"
        onClick={() => onFill(code)}
        className="ml-auto rounded-sm px-8 py-4 font-medium text-signal hover:bg-signal-tint"
      >
        {t("demo.fill")}
      </button>
    </div>
  );
}
