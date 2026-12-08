import { useEffect, useState } from "react";
import { useLocale } from "../lib/i18n";
import { DEMO_ACCOUNTS, DEMO_PASSWORD, findAccount, type DemoAccount } from "./accounts";
import { currentCode, secondsRemaining } from "./totp";

type WithTotp = DemoAccount & { totpSecret: string };

function hasTotp(account: DemoAccount): account is WithTotp {
  return account.totpSecret !== null;
}

/** Seconds left in the current 30 s TOTP window, ticking once a second. */
export function useCountdown(): number {
  const [seconds, setSeconds] = useState(() => secondsRemaining());
  useEffect(() => {
    const id = setInterval(() => setSeconds(secondsRemaining()), 1000);
    return () => clearInterval(id);
  }, []);
  return seconds;
}

/** The live code of one demo account, or `null` when it has no second factor. */
export function useLiveCode(login: string): string | null {
  const secret = findAccount(login)?.totpSecret ?? null;
  const [code, setCode] = useState<string | null>(null);
  useEffect(() => {
    if (!secret) return;
    let cancelled = false;
    const tick = () =>
      void currentCode(secret).then((next) => {
        if (!cancelled) setCode(next);
      });
    tick();
    const id = setInterval(tick, 1000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [secret]);
  return secret ? code : null;
}

function useLiveCodes(): Record<string, string> {
  const [codes, setCodes] = useState<Record<string, string>>({});

  useEffect(() => {
    const withTotp = DEMO_ACCOUNTS.filter(hasTotp);
    let cancelled = false;

    async function tick() {
      const entries = await Promise.all(
        withTotp.map(async (a) => [a.login, await currentCode(a.totpSecret)] as const),
      );
      if (!cancelled) setCodes(Object.fromEntries(entries));
    }

    void tick();
    const id = setInterval(() => void tick(), 1000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  return codes;
}

/**
 * Shown only when `VITE_DEMO=1` (DEMO-U0): the logins, shared password and live TOTP
 * codes for the roster in `accounts.ts`, so whoever is presenting doesn't need a phone
 * with an authenticator app for every demo role. Closed by default — the credentials
 * stay off the screen until the presenter opens it.
 */
export function DemoHint() {
  const { t } = useLocale();
  const codes = useLiveCodes();
  const seconds = useCountdown();

  return (
    <details className="rounded-md border border-line bg-paper text-small text-sub">
      <summary className="cursor-pointer select-none px-12 py-8 font-medium text-ink">
        <span className="mr-6 rounded-sm bg-signal-tint px-6 py-2 text-caption font-bold uppercase text-signal">
          {t("demo.badge")}
        </span>
        {t("demo.toggle")}
      </summary>
      <div className="grid gap-6 border-t border-line px-12 py-8">
        <p>{t("demo.password", { password: DEMO_PASSWORD })}</p>
        <ul className="grid gap-4">
          {DEMO_ACCOUNTS.map((account) => (
            <li key={account.login} className="flex flex-wrap items-baseline gap-6">
              <code className="font-mono text-ink">{account.login}</code>
              <span>{t(`role.${account.role}`)}</span>
              <span className="tabular-nums">
                {account.totpSecret
                  ? t("demo.totp", { code: codes[account.login] ?? "······", seconds })
                  : t("demo.noTotp")}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}
