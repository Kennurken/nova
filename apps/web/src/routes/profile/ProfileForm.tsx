import {
  ABOUT_MAX,
  CONTACT_MAX,
  PROJECT_ABOUT_MAX,
  PROJECT_TITLE_MAX,
  PROJECTS_MAX,
  SERVICES,
  URL_MAX,
  type ContactService,
  type ProfileOut,
} from "@nova/api-client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { profilesApi } from "../../lib/authStore";
import { useLocale } from "../../lib/i18n";
import { Button } from "../../ui/Button";
import { Checkbox } from "../../ui/Checkbox";
import { PageHeader } from "../../ui/PageHeader";
import { Panel } from "../../ui/Panel";
import { TextArea } from "../../ui/TextArea";
import { TextField } from "../../ui/TextField";
import { checkDraft, draftOf, type DraftErrors, type DraftProject } from "./draft";
import { PhotoField } from "./PhotoField";

const INPUT: Record<ContactService, { type: string; autoComplete: string }> = {
  github: { type: "text", autoComplete: "off" },
  linkedin: { type: "text", autoComplete: "off" },
  telegram: { type: "text", autoComplete: "off" },
  whatsapp: { type: "tel", autoComplete: "tel" },
};

const NO_ERRORS: DraftErrors = new Set();

export function ProfileForm({
  profile,
  onPhoto,
  onSaved,
  onCancel,
  onDirty,
}: {
  profile: ProfileOut;
  onPhoto: (photo: string | null) => void;
  onSaved: (profile: ProfileOut) => void;
  onCancel: () => void;
  /** True while there is text that leaving the page would lose. */
  onDirty: (dirty: boolean) => void;
}) {
  const { t } = useLocale();
  const form = useRef<HTMLFormElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const [start] = useState(() => draftOf(profile));
  const [draft, setDraft] = useState(start);
  const [errors, setErrors] = useState<DraftErrors>(NO_ERRORS);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const nextKey = useRef(start.projects.length);

  const dirty = JSON.stringify(draft) !== JSON.stringify(start);
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);

  /** Typing in a marked field takes its mark away; the rest wait for the next save. */
  function forgive(field: string) {
    if (!errors.has(field)) return;
    setErrors(new Set([...errors].filter((name) => name !== field)));
  }

  function setContact(service: ContactService, change: { value?: string; public?: boolean }) {
    forgive(service);
    setDraft((now) => ({
      ...now,
      contacts: { ...now.contacts, [service]: { ...now.contacts[service], ...change } },
    }));
  }

  function setProject(key: number, change: Partial<DraftProject>) {
    for (const field of Object.keys(change)) forgive(`${field}-${key}`);
    setDraft((now) => ({
      ...now,
      projects: now.projects.map((row) => (row.key === key ? { ...row, ...change } : row)),
    }));
  }

  function addProject() {
    const key = nextKey.current++;
    setDraft((now) => ({
      ...now,
      projects: [...now.projects, { key, title: "", about: "", url: "" }],
    }));
    requestAnimationFrame(() =>
      form.current?.querySelector<HTMLElement>(`[name="title-${key}"]`)?.focus(),
    );
  }

  function removeProject(key: number) {
    setDraft((now) => ({ ...now, projects: now.projects.filter((row) => row.key !== key) }));
    setErrors(new Set([...errors].filter((name) => !name.endsWith(`-${key}`))));
    requestAnimationFrame(() => add.current?.focus());
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setFailed(false);
    const checked = checkDraft(draft);
    if ("errors" in checked) {
      setErrors(checked.errors);
      requestAnimationFrame(() =>
        form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
      );
      return;
    }
    setErrors(NO_ERRORS);
    setBusy(true);
    try {
      onSaved(await profilesApi.save(checked.body));
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  return (
    <div className="max-w-measure">
      <PageHeader title={t("profile.editTitle")} />
      <form ref={form} noValidate onSubmit={(event) => void submit(event)} className="grid gap-24">
        <PhotoField name={profile.full_name ?? ""} photo={profile.photo} onChange={onPhoto} />

        <Panel padded>
          <TextArea
            name="about"
            label={t("profile.about")}
            hint={t("profile.aboutHint", { left: ABOUT_MAX - draft.about.length })}
            maxLength={ABOUT_MAX}
            value={draft.about}
            onChange={(event) => setDraft({ ...draft, about: event.target.value })}
          />
        </Panel>

        <Panel title={t("profile.contacts")} padded>
          <p className="mb-16 text-small text-sub">{t("profile.contactsHint")}</p>
          <div className="grid gap-16">
            {SERVICES.map((service) => (
              <div
                key={service}
                role="group"
                aria-label={t(`profile.service.${service}`)}
                className="grid gap-x-16 phone:grid-cols-[minmax(0,1fr)_auto]"
              >
                <TextField
                  {...INPUT[service]}
                  name={service}
                  label={t(`profile.service.${service}`)}
                  hint={t(`profile.hint.${service}`)}
                  error={errors.has(service) ? t(`profile.error.${service}`) : undefined}
                  maxLength={CONTACT_MAX}
                  autoCapitalize="none"
                  spellCheck={false}
                  value={draft.contacts[service].value}
                  onChange={(event) => setContact(service, { value: event.target.value })}
                />
                <Checkbox
                  // Level with the input: the label's line and its gap above.
                  className="phone:mt-[26px] phone:self-start"
                  label={t("profile.show")}
                  checked={draft.contacts[service].public}
                  onChange={(event) => setContact(service, { public: event.target.checked })}
                />
              </div>
            ))}
          </div>
        </Panel>

        <Panel title={t("profile.projects")} padded>
          <p className="text-small text-sub">{t("profile.projectsHint", { max: PROJECTS_MAX })}</p>
          {draft.projects.map((project, index) => {
            const { key } = project;
            const number = index + 1;
            return (
              <fieldset key={key} className="mt-16 grid min-w-0 gap-12 border-t border-line pt-12">
                <legend className="sr-only">{t("profile.project", { number })}</legend>
                <div className="flex items-center justify-between gap-12">
                  <span aria-hidden="true" className="font-semibold">
                    {t("profile.project", { number })}
                  </span>
                  <Button
                    variant="quiet"
                    aria-label={t("profile.removeProject", { number })}
                    onClick={() => removeProject(key)}
                  >
                    {t("profile.remove")}
                  </Button>
                </div>
                <TextField
                  name={`title-${key}`}
                  label={t("profile.projectTitle")}
                  error={errors.has(`title-${key}`) ? t("profile.error.title") : undefined}
                  maxLength={PROJECT_TITLE_MAX}
                  value={project.title}
                  onChange={(event) => setProject(key, { title: event.target.value })}
                />
                <TextArea
                  name={`about-${key}`}
                  label={t("profile.projectAbout")}
                  maxLength={PROJECT_ABOUT_MAX}
                  value={project.about}
                  onChange={(event) => setProject(key, { about: event.target.value })}
                />
                <TextField
                  name={`url-${key}`}
                  type="url"
                  label={t("profile.projectUrl")}
                  error={errors.has(`url-${key}`) ? t("profile.error.url") : undefined}
                  maxLength={URL_MAX}
                  autoCapitalize="none"
                  value={project.url}
                  onChange={(event) => setProject(key, { url: event.target.value })}
                />
              </fieldset>
            );
          })}
          {draft.projects.length < PROJECTS_MAX ? (
            <Button ref={add} variant="secondary" className="mt-16" onClick={addProject}>
              {t("profile.addProject")}
            </Button>
          ) : null}
        </Panel>

        <div className="grid gap-12">
          <p role="alert" className="font-medium text-busy empty:hidden">
            {failed
              ? t("profile.saveError")
              : errors.size > 0
                ? t("profile.fixErrors", { count: errors.size })
                : null}
          </p>
          <div className="flex flex-wrap gap-8">
            <Button type="submit" loading={busy}>
              {t("action.save")}
            </Button>
            <Button
              variant="quiet"
              disabled={busy}
              onClick={() => {
                if (!dirty || window.confirm(t("profile.leave"))) onCancel();
              }}
            >
              {t("action.cancel")}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
