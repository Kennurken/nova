import type { SignInStep } from "@nova/api-client";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { authApi } from "../../lib/authStore";
import { useLocale } from "../../lib/i18n";
import { Button } from "../../ui/Button";
import { CopyIcon } from "../../ui/icons";
import { LoadingState } from "../../ui/States";
import { TextField } from "../../ui/TextField";
import { FormError } from "./FormError";
import { signInErrorMessage } from "./signInError";

export interface EnrollStepProps {
  challengeToken: string;
  onDone: (outcome: SignInStep) => void | Promise<void>;
  onBack?: () => void;
}

/** Groups a secret into 4-character blocks, easier to read and type: "ABCD EFGH IJKL". */
function formatSecret(secret: string): string {
  return (secret.match(/.{1,4}/g) ?? [secret]).join(" ");
}

export function EnrollStep({ challengeToken, onDone, onBack }: EnrollStepProps) {
  const { t } = useLocale();
  const titleId = useId();
  const started = useRef(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    authApi
      .startTotpEnrollment(challengeToken)
      .then((enrollment) => setSecret(enrollment.secret))
      .catch((cause: unknown) => setError(signInErrorMessage(t, cause)));
  }, [challengeToken, t]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!code.trim()) {
      setError(t("signIn.required"));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await onDone(await authApi.confirmTotpEnrollment(challengeToken, code));
    } catch (cause) {
      setError(signInErrorMessage(t, cause));
    } finally {
      setLoading(false);
    }
  }

  async function handleCopy() {
    if (!secret) return;
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard denied: the key is still selectable as plain text.
    }
  }

  if (!secret && !error) return <LoadingState />;

  return (
    <form onSubmit={handleSubmit} noValidate className="grid gap-20" aria-labelledby={titleId}>
      <div>
        <h1 id={titleId} className="text-login-title font-bold text-ink">
          {t("signIn.enroll.title")}
        </h1>
        <p className="mt-4 text-sub">{t("signIn.enroll.lede")}</p>
      </div>
      {secret ? (
        <div className="grid gap-6">
          <span className="text-table font-medium text-ink">{t("signIn.enroll.secretLabel")}</span>
          <div className="flex items-center gap-8 rounded-md border border-field bg-paper px-12 py-8">
            <code className="min-w-0 flex-1 overflow-x-auto font-mono text-table tracking-wide text-ink">
              {formatSecret(secret)}
            </code>
            <button
              type="button"
              onClick={handleCopy}
              className="flex shrink-0 items-center gap-6 rounded-sm px-8 py-4 text-small font-medium text-signal hover:bg-signal-tint"
            >
              <CopyIcon />
              {copied ? t("signIn.enroll.copied") : t("signIn.enroll.copySecret")}
            </button>
          </div>
        </div>
      ) : null}
      <TextField
        label={t("signIn.enroll.codeLabel")}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={8}
        required
        value={code}
        onChange={(event) => setCode(event.target.value)}
        disabled={loading}
      />
      <div className="grid gap-12">
        <Button type="submit" loading={loading} disabled={!secret}>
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
