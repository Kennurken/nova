import { useId, useState } from "react";
import { useLocale } from "../../lib/i18n";
import { Button } from "../../ui/Button";
import { Checkbox } from "../../ui/Checkbox";

export interface RecoveryCodesProps {
  codes: readonly string[];
  onContinue: () => void;
}

/** Shown once, right after TOTP enrolment: the codes are never shown again. */
export function RecoveryCodes({ codes, onContinue }: RecoveryCodesProps) {
  const { t } = useLocale();
  const titleId = useId();
  const [saved, setSaved] = useState(false);

  return (
    <div role="group" className="grid gap-20" aria-labelledby={titleId}>
      <div>
        <h1 id={titleId} className="text-login-title font-bold text-ink">
          {t("signIn.recovery.title")}
        </h1>
        <p className="mt-4 text-sub">{t("signIn.recovery.lede")}</p>
      </div>
      <ol className="grid list-none grid-cols-2 gap-8 rounded-md border border-line bg-paper p-16 font-mono text-table text-ink">
        {codes.map((code, index) => (
          <li key={code} className="tabular-nums">
            <span className="text-sub">{index + 1}.</span> {code}
          </li>
        ))}
      </ol>
      <Checkbox
        label={t("signIn.recovery.confirmSaved")}
        checked={saved}
        onChange={(event) => setSaved(event.target.checked)}
      />
      <Button onClick={onContinue} disabled={!saved}>
        {t("signIn.recovery.continue")}
      </Button>
    </div>
  );
}
