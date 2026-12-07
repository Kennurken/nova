import { ApiError, type PilotContactRole } from "@nova/api-client";
import { useState, type FormEvent } from "react";
import { leadsApi } from "../../lib/authStore";
import { useLocale } from "../../lib/i18n";
import { Button } from "../../ui/Button";
import { Checkbox } from "../../ui/Checkbox";
import { Select } from "../../ui/Select";
import { TextField } from "../../ui/TextField";

/** Which consent text this form shows; sent with the request (COMPLIANCE.md). */
export const CONSENT_VERSION = "pilot-2026-12-07";

const ROLES: readonly PilotContactRole[] = ["rectorate", "it", "dean_office", "curator", "other"];
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

type Phase = "idle" | "sending" | "sent" | "failed" | "limited";

/**
 * The pilot request (DEMO-W1 → `POST /public/pilot-requests`, DEMO-B5). The consent box
 * starts unticked and is as visible as the button; optional fields say so. In the demo
 * build the request reaches the in-browser mock and is kept nowhere.
 */
export function PilotForm({ demo }: { demo: boolean }) {
  const { t, locale } = useLocale();
  const [phase, setPhase] = useState<Phase>("idle");
  const [touched, setTouched] = useState(false);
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
    if (required.some((v) => !v.trim()) || !EMAIL.test(form.email.trim()) || !form.consent) return;
    setPhase("sending");
    try {
      await leadsApi.requestPilot({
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
      });
      setPhase("sent");
    } catch (cause) {
      setPhase(cause instanceof ApiError && cause.status === 429 ? "limited" : "failed");
    }
  }

  if (phase === "sent") {
    return (
      <div
        role="status"
        className="grid max-w-[40rem] gap-8 rounded-lg bg-surface p-20 inset-ring inset-ring-line"
      >
        <p className="text-body font-semibold">{t("landing.pilot.sent")}</p>
        {demo ? <p className="text-small text-sub">{t("landing.pilot.demoSent")}</p> : null}
      </div>
    );
  }

  const optional = t("landing.pilot.optional");
  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="grid max-w-[40rem] gap-16">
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
          autoComplete="tel"
          value={form.phone}
          onChange={set("phone")}
          maxLength={32}
        />
        <TextField
          label={t("landing.pilot.website")}
          hint={optional}
          type="url"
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
      {phase === "failed" || phase === "limited" ? (
        <p role="alert" className="text-small text-busy">
          {t(phase === "limited" ? "landing.pilot.tooMany" : "landing.pilot.failed")}
        </p>
      ) : null}
      <Button type="submit" loading={phase === "sending"} className="justify-self-start">
        {t("landing.pilot.submit")}
      </Button>
    </form>
  );
}
