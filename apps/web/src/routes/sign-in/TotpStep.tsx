import type { SignInStep } from "@nova/api-client";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { authApi } from "../../lib/authStore";
import { useLocale } from "../../lib/i18n";
import { Button } from "../../ui/Button";
import { TextField } from "../../ui/TextField";
import { FormError } from "./FormError";
import { signInErrorMessage } from "./signInError";

export interface TotpStepProps {
  challengeToken: string;
  onDone: (outcome: SignInStep) => void | Promise<void>;
  onBack?: () => void;
  /** Demo build only: the live code of this account, with a way to fill it in. */
  renderCodeHint?: ((fill: (code: string) => void) => ReactNode) | undefined;
}

export function TotpStep({ challengeToken, onDone, onBack, renderCodeHint }: TotpStepProps) {
  const { t } = useLocale();
  const titleId = useId();
  const [useRecovery, setUseRecovery] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!value.trim()) {
      setError(t("signIn.required"));
      return;
    }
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
    <form onSubmit={handleSubmit} noValidate className="grid gap-20" aria-labelledby={titleId}>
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
      {useRecovery ? null : renderCodeHint?.(setValue)}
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
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            className="justify-self-start rounded-sm text-small font-medium text-signal hover:underline"
          >
            {t("signIn.back")}
          </button>
        ) : null}
      </div>
      <FormError>{error}</FormError>
    </form>
  );
}
