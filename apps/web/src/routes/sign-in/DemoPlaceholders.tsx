import { useLocale } from "../../lib/i18n";
import { buttonClass } from "../../ui/Button";

/** Same order as `QUICK_LOGINS` in `demo/QuickSignIn.tsx`. */
const QUICK_ROLES = ["curator", "teacher", "student", "university_admin"] as const;

/**
 * Holds the place of the demo blocks while their chunk loads. Same markup and the same
 * words as the real block, only invisible: the label and the role buttons wrap exactly
 * like the real ones, so the centred form does not jump when the chunk arrives.
 */
export function QuickSignInPlaceholder() {
  const { t } = useLocale();
  return (
    <div aria-hidden="true" className="invisible grid gap-8">
      <span className="text-table font-medium">
        <span className="mr-6 px-6 py-2 text-caption font-bold">{t("demo.badge")}</span>
        {t("demo.signInAs")}
      </span>
      <div className="grid grid-cols-2 gap-8">
        {QUICK_ROLES.map((role) => (
          <span
            key={role}
            className={buttonClass("secondary", "min-h-control px-12 py-4 text-small")}
          >
            {t(`role.${role}`)}
          </span>
        ))}
      </div>
    </div>
  );
}

export function DemoHintPlaceholder() {
  const { t } = useLocale();
  return (
    <div aria-hidden="true" className="invisible rounded-md border border-line text-small">
      <div className="px-12 py-8 font-medium">
        <span className="mr-6 px-6 py-2 text-caption font-bold uppercase">{t("demo.badge")}</span>
        {t("demo.toggle")}
      </div>
    </div>
  );
}
