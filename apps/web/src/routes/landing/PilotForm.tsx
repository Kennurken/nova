import { ApiError, type PilotContactRole } from "@nova/api-client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { leadsApi } from "../../lib/authStore";
import { useLocale } from "../../lib/i18n";
import { Button } from "../../ui/Button";
import { Checkbox } from "../../ui/Checkbox";
import { Select } from "../../ui/Select";
import { TextField } from "../../ui/TextField";

const PROBLEM = {
  failed: "landing.pilot.failed",
  limited: "landing.pilot.tooMany",
  slow: "landing.pilot.slow",
  offline: "landing.pilot.offline",
} as const;

/** Which consent text this form shows; sent with the request (COMPLIANCE.md). */
export const CONSENT_VERSION = "pilot-2026-12-07";

const ROLES: readonly PilotContactRole[] = ["rectorate", "it", "dean_office", "curator", "other"];
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** No answer by then and the request counts as failed: never an endless spinner (LND-039). */
export const SEND_TIMEOUT_MS = 15_000;

type Phase = "idle" | "sending" | "sent" | "failed" | "limited" | "slow" | "offline" | "back";

const isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

class SendTimeout extends Error {}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new SendTimeout()), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * The pilot request (DEMO-W1 → `POST /public/pilot-requests`, DEMO-B5). The consent box
 * starts unticked and is as visible as the button; optional fields say so. In the demo
 * build the request reaches the in-browser mock and is kept nowhere.
 */
export function PilotForm({ demo }: { demo: boolean }) {
  const { t, locale } = useLocale();
  const [phase, setPhase] = useState<Phase>("idle");
  const [touched, setTouched] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  // Offline: what was typed stays in the form; say so when the connection is back.
  useEffect(() => {
    const onOnline = () => setPhase((current) => (current === "offline" ? "back" : current));
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, []);
  const [form, setForm] = useState({
    university_name: "",
    city: "",
    website: "",
    contact_name: "",
    contact_role: "" as PilotContactRole | "",
    email: "",
    phone: "",
    comment: "",
    consent: false,
  });

  const set =
    (key: keyof typeof form) =>
    (event: { target: { value: string } }): void =>
      setForm((current) => ({ ...current, [key]: event.target.value }));

  const missing = (value: string) => (touched && !value.trim() ? t("field.required") : undefined);
  const emailError =
    touched && !form.email.trim()
      ? t("field.required")
      : touched && !EMAIL.test(form.email.trim())
        ? t("landing.pilot.invalidEmail")
        : undefined;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    const required = [form.university_name, form.city, form.contact_name, form.contact_role];
    if (required.some((v) => !v.trim()) || !EMAIL.test(form.email.trim()) || !form.consent) {
      // After React paints the errors, take the person to the first one.
      requestAnimationFrame(() => {
        formRef.current
          ?.querySelector<HTMLElement>(
            '[aria-invalid="true"], input[type="checkbox"]:not(:checked)',
          )
          ?.focus();
      });
      return;
    }
    if (isOffline()) {
      setPhase("offline");
      return;
    }
    setPhase("sending");
    try {
      await withTimeout(
        leadsApi.requestPilot({
          university_name: form.university_name.trim(),
          city: form.city.trim(),
          website: form.website.trim() || null,
          contact_name: form.contact_name.trim(),
          contact_role: form.contact_role as PilotContactRole,
          email: form.email.trim(),
          phone: form.phone.trim() || null,
          comment: form.comment.trim() || null,
          language: locale,
          consent: true,
          consent_version: CONSENT_VERSION,
        }),
        SEND_TIMEOUT_MS,
      );
      setPhase("sent");
    } catch (cause) {
      setPhase(
        cause instanceof SendTimeout
          ? "slow"
          : cause instanceof ApiError
            ? cause.status === 429
              ? "limited"
              : "failed"
            : isOffline()
              ? "offline"
              : "failed",
      );
    }
  }

  if (phase === "sent") {
    return (
      <div
        role="status"
        className="grid content-start gap-8 rounded-lg bg-surface p-20 inset-ring inset-ring-line"
      >
        <p className="text-body font-semibold">{t("landing.pilot.sent")}</p>
        {demo ? <p className="text-small text-sub">{t("landing.pilot.demoSent")}</p> : null}
      </div>
    );
  }

  const optional = t("landing.pilot.optional");
  return (
    <form
      ref={formRef}
      noValidate
      onSubmit={(event) => void submit(event)}
      className="grid min-w-0 gap-16"
    >
      <div className="grid gap-16 stack:grid-cols-2">
        <TextField
          label={t("landing.pilot.university")}
          required
          autoComplete="organization"
          value={form.university_name}
          onChange={set("university_name")}
          error={missing(form.university_name)}
          maxLength={200}
        />
        <TextField
          label={t("landing.pilot.city")}
          required
          autoComplete="address-level2"
          value={form.city}
          onChange={set("city")}
          error={missing(form.city)}
          maxLength={100}
        />
        <TextField
          label={t("landing.pilot.name")}
          required
          autoComplete="name"
          value={form.contact_name}
          onChange={set("contact_name")}
          error={missing(form.contact_name)}
          maxLength={200}
        />
        <Select
          label={t("landing.pilot.role")}
          required
          value={form.contact_role}
          onChange={set("contact_role")}
          error={missing(form.contact_role)}
          options={ROLES.map((role) => ({ value: role, label: t(`landing.pilot.roles.${role}`) }))}
        />
        <TextField
          label={t("landing.pilot.email")}
          required
          type="email"
          inputMode="email"
          autoComplete="email"
          value={form.email}
          onChange={set("email")}
          error={emailError}
          maxLength={254}
        />
        <TextField
          label={t("landing.pilot.phone")}
          hint={optional}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          value={form.phone}
          onChange={set("phone")}
          maxLength={32}
        />
        <TextField
          label={t("landing.pilot.website")}
          hint={optional}
          type="url"
          inputMode="url"
          autoComplete="url"
          value={form.website}
          onChange={set("website")}
          maxLength={300}
          className="stack:col-span-2"
        />
        <TextField
          label={t("landing.pilot.comment")}
          hint={optional}
          value={form.comment}
          onChange={set("comment")}
          maxLength={2000}
          className="stack:col-span-2"
        />
      </div>
      <div className="grid gap-4">
        <Checkbox
          label={t("landing.pilot.consent")}
          checked={form.consent}
          onChange={(event) => setForm((c) => ({ ...c, consent: event.target.checked }))}
        />
        {touched && !form.consent ? (
          <p className="text-small text-busy">{t("landing.pilot.consentRequired")}</p>
        ) : null}
      </div>
      {phase in PROBLEM ? (
        <p role="alert" className="text-small text-busy">
          {t(PROBLEM[phase as keyof typeof PROBLEM])}
        </p>
      ) : null}
      {phase === "back" ? (
        <p role="status" className="text-small text-free-text">
          {t("landing.pilot.back")}
        </p>
      ) : null}
      <Button type="submit" loading={phase === "sending"} className="justify-self-start">
        {t(phase in PROBLEM ? "landing.pilot.retry" : "landing.pilot.submit")}
      </Button>
    </form>
  );
}
