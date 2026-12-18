import { useId } from "react";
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
