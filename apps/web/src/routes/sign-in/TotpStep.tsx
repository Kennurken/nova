import type { SignInStep } from "@nova/api-client";
import { useId, useState, type FormEvent } from "react";
import { authApi } from "../../lib/authStore";
import { useLocale } from "../../lib/i18n";
import { Button } from "../../ui/Button";
import { TextField } from "../../ui/TextField";
import { FormError } from "./FormError";
import { signInErrorMessage } from "./signInError";

export interface TotpStepProps {
  challengeToken: string;
  onDone: (outcome: SignInStep) => void | Promise<void>;
}

export function TotpStep({ challengeToken, onDone }: TotpStepProps) {
  const { t } = useLocale();
  const titleId = useId();
  const [useRecovery, setUseRecovery] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const factor = useRecovery ? { recovery_code: value } : { code: value };
      await onDone(await authApi.verifySecondFactor(challengeToken, factor));
    } catch (cause) {
      setError(signInErrorMessage(t, cause));
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-20" aria-labelledby={titleId}>
      <div>
        <h1 id={titleId} className="text-login-title font-bold text-ink">
          {t("signIn.totp.title")}
        </h1>
        <p className="mt-4 text-sub">{t("signIn.totp.lede")}</p>
      </div>
      <TextField
        label={useRecovery ? t("signIn.totp.recoveryLabel") : t("signIn.totp.codeLabel")}
        inputMode={useRecovery ? undefined : "numeric"}
        autoComplete="one-time-code"
        required
        value={value}
        onChange={(event) => setValue(event.target.value)}
        disabled={loading}
      />
      <FormError>{error}</FormError>
      <div className="grid gap-12">
        <Button type="submit" loading={loading}>
          {t("action.continue")}
        </Button>
        <button
          type="button"
          onClick={() => {
            setUseRecovery((previous) => !previous);
            setValue("");
            setError(null);
          }}
          className="justify-self-start text-small font-medium text-signal hover:underline"
        >
          {useRecovery ? t("signIn.totp.useCode") : t("signIn.totp.useRecovery")}
        </button>
      </div>
    </form>
  );
}
