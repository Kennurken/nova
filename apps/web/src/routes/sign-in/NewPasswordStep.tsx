import type { SignInStep } from "@nova/api-client";
import { useId, useState, type FormEvent } from "react";
import { authApi } from "../../lib/authStore";
import { useLocale } from "../../lib/i18n";
import { Button } from "../../ui/Button";
import { TextField } from "../../ui/TextField";
import { FormError } from "./FormError";
import { signInErrorMessage } from "./signInError";

export interface NewPasswordStepProps {
  challengeToken: string;
  onDone: (outcome: SignInStep) => void | Promise<void>;
  onBack?: () => void;
}

export function NewPasswordStep({ challengeToken, onDone, onBack }: NewPasswordStepProps) {
  const { t } = useLocale();
  const titleId = useId();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!password || !confirm) {
      setError(t("signIn.required"));
      return;
    }
    if (password.length < 12) {
      setError(t("signIn.password.newHint"));
      return;
    }
    if (password !== confirm) {
      setError(t("signIn.password.mismatch"));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await onDone(await authApi.changeInitialPassword(challengeToken, password));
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
          {t("signIn.password.title")}
        </h1>
        <p className="mt-4 text-sub">{t("signIn.password.lede")}</p>
      </div>
      <TextField
        label={t("signIn.password.newLabel")}
        hint={t("signIn.password.newHint")}
        type="password"
        autoComplete="new-password"
        minLength={12}
        maxLength={128}
        required
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        disabled={loading}
      />
      <TextField
        label={t("signIn.password.confirmLabel")}
        type="password"
        autoComplete="new-password"
        required
        value={confirm}
        onChange={(event) => setConfirm(event.target.value)}
        disabled={loading}
      />
      <div className="grid gap-12">
        <Button type="submit" loading={loading}>
          {t("action.continue")}
        </Button>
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
