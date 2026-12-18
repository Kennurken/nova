import { useEffect, useId, useState } from "react";
import { currentCode, secondsRemaining } from "../../demo/totp";
import { useLocale } from "../../lib/i18n";
import { buttonClass } from "../../ui/Button";

/**
 * Showcase build of the real web app (`VITE_SHOWCASE_LOGINS` set, see docs/ops/deploy.md):
 * "Sign in as" buttons for the defense. Unlike the demo build they fill the login only:
 * the password is typed and staff still pass TOTP, so the page gives nobody a way in.
 *
 * `VITE_SHOWCASE_LOGINS` is `role:login,role:login`, e.g. `student:st.x.01,teacher:t.y`.
 */
const ROLES = [
  "student",
  "group_leader",
  "teacher",
  "curator",
  "dean_office",
  "rectorate",
  "university_admin",
] as const;
type ShowcaseRole = (typeof ROLES)[number];

function isRole(value: string): value is ShowcaseRole {
  return (ROLES as readonly string[]).includes(value);
}

export interface ShowcaseAccount {
  role: ShowcaseRole;
  login: string;
}

export function parseShowcaseLogins(raw: string | undefined): ShowcaseAccount[] {
  if (!raw) return [];
  return raw.split(",").flatMap((pair) => {
    const [role, login] = pair.split(":").map((part) => part.trim());
    return role && login && isRole(role) ? [{ role, login: login.toLowerCase() }] : [];
  });
}

const ACCOUNTS = parseShowcaseLogins(import.meta.env.VITE_SHOWCASE_LOGINS as string | undefined);

export const SHOWCASE_ENABLED = ACCOUNTS.length > 0;

export interface ShowcaseSignInProps {
  login: string;
  onPick: (login: string, password: string) => void;
}

export function ShowcaseSignIn({ login, onPick }: ShowcaseSignInProps) {
  const { t } = useLocale();
  const labelId = useId();
  return (
    <div role="group" aria-labelledby={labelId} className="grid gap-8">
      <span id={labelId} className="text-table font-medium text-ink">
        {t("demo.signInAs")}
      </span>
      <div className="grid grid-cols-2 gap-8">
        {ACCOUNTS.map((account, index) => {
          const active = login === account.login;
          // An odd last button takes the whole row instead of hanging alone.
          const wide = index === ACCOUNTS.length - 1 && ACCOUNTS.length % 2 === 1;
          return (
            <button
              key={account.login}
              type="button"
              aria-pressed={active}
              onClick={() => onPick(account.login, "")}
              className={buttonClass(
                "secondary",
                `min-h-control px-12 py-4 text-small aria-pressed:bg-signal-tint aria-pressed:text-signal aria-pressed:inset-ring-signal${wide ? " col-span-2" : ""}`,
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

/**
 * `VITE_SHOWCASE_TOTP` is `login:SECRET,login:SECRET` (base32, as in the authenticator
 * link). Owner's decision for the defense server (2026-12-18): staff codes shown on the
 * TOTP step like in the demo build. Anyone who opens the build can read these secrets;
 * rotate them after the defense (`seed-demo` sets new ones).
 */
export function parseShowcaseTotp(raw: string | undefined): Map<string, string> {
  const secrets = new Map<string, string>();
  for (const pair of (raw ?? "").split(",")) {
    const [login, secret] = pair.split(":").map((part) => part.trim());
    if (login && secret && /^[A-Z2-7]+=*$/i.test(secret)) {
      secrets.set(login.toLowerCase(), secret.toUpperCase());
    }
  }
  return secrets;
}

const TOTP_SECRETS = parseShowcaseTotp(import.meta.env.VITE_SHOWCASE_TOTP as string | undefined);

export const SHOWCASE_TOTP_ENABLED = TOTP_SECRETS.size > 0;

export interface ShowcaseTotpCodeProps {
  login: string;
  onFill: (code: string) => void;
}

/** The live code of the staff account signing in, with seconds left and "Fill". */
export function ShowcaseTotpCode({ login, onFill }: ShowcaseTotpCodeProps) {
  const { t } = useLocale();
  const secret = TOTP_SECRETS.get(login.trim().toLowerCase()) ?? null;
  const [code, setCode] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(() => secondsRemaining());
  useEffect(() => {
    if (!secret) return;
    let cancelled = false;
    const tick = () => {
      setSeconds(secondsRemaining());
      void currentCode(secret).then((next) => {
        if (!cancelled) setCode(next);
      });
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [secret]);
  if (!secret || !code) return null;
  return (
    <div className="flex flex-wrap items-center gap-12 rounded-md border border-line bg-paper px-12 py-8 text-small text-sub">
      <span>{t("demo.codeFor")}</span>
      <code className="font-mono text-body font-bold tracking-wide text-ink tabular-nums">
        {code}
      </code>
      <span className="tabular-nums" aria-hidden="true">
        {seconds}s
      </span>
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
