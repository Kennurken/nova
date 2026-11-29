import type { SignInStep } from "@zofu/api-client";
import { useId, useState, type FormEvent } from "react";
import { authApi } from "../../lib/authStore";
import { useLocale } from "../../lib/i18n";
import { Button } from "../../ui/Button";
import { TextField } from "../../ui/TextField";
import { FormError } from "./FormError";
import { signInErrorMessage } from "./signInError";

export interface CredentialsStepProps {
  onDone: (outcome: SignInStep) => void | Promise<void>;
}

export function CredentialsStep({ onDone }: CredentialsStepProps) {
  const { t } = useLocale();
  const titleId = useId();
  const [university, setUniversity] = useState("demo");
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await onDone(await authApi.signIn({ university, login, password }));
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
          {t("signIn.title")}
        </h1>
        <p className="mt-4 text-sub">{t("signIn.lede")}</p>
      </div>
      <TextField
        label={t("signIn.universityLabel")}
        autoComplete="organization"
        required
        value={university}
        onChange={(event) => setUniversity(event.target.value)}
        disabled={loading}
      />
      <TextField
        label={t("signIn.loginLabel")}
        autoComplete="username"
        required
        value={login}
        onChange={(event) => setLogin(event.target.value)}
        disabled={loading}
      />
      <TextField
        label={t("signIn.passwordLabel")}
        type="password"
        autoComplete="current-password"
        required
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        disabled={loading}
      />
      <FormError>{error}</FormError>
      <Button type="submit" loading={loading}>
        {t("action.signIn")}
      </Button>
    </form>
  );
}
