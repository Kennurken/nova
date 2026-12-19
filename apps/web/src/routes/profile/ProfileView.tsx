import { contactUrl, SERVICES, type ProfileOut } from "@nova/api-client";
import type { ReactNode } from "react";
import { useLocale } from "../../lib/i18n";
import { skinOf } from "../../lib/skin";
import { Avatar } from "../../ui/Avatar";
import { Button } from "../../ui/Button";
import { PageHeader } from "../../ui/PageHeader";
import { Panel } from "../../ui/Panel";
import { EmptyState } from "../../ui/States";
import { frameRing, itemName } from "../shop/catalog";

function OutLink({ href, children }: { href: string; children: ReactNode }) {
  const { t } = useLocale();
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="inline-flex min-h-[32px] items-center rounded-sm font-medium text-signal underline underline-offset-4 [overflow-wrap:anywhere] touch:min-h-tap"
    >
      {children}
      <span className="sr-only">, {t("profile.newTab")}</span>
    </a>
  );
}

/** "77001234567" → "+7 700 123 45 67"; other countries stay one row of digits. */
export function shownContact(service: string, value: string): string {
  if (service === "telegram") return `@${value}`;
  if (service !== "whatsapp") return value;
  const local = /^7(\d{3})(\d{3})(\d{2})(\d{2})$/.exec(value);
  return local ? `+7 ${local.slice(1).join(" ")}` : `+${value}`;
}

const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");

/** A student's page: who they are and where they study, then their words, work, contacts. */
export function ProfileView({
  profile,
  own,
  onEdit,
}: {
  profile: ProfileOut;
  own: boolean;
  onEdit: () => void;
}) {
  const { t } = useLocale();
  const name = profile.full_name ?? "";
  const contacts = SERVICES.flatMap((service) => {
    const contact = profile.contacts[service];
    return contact ? [{ service, ...contact }] : [];
  });
  const blank = !profile.about && contacts.length === 0 && profile.projects.length === 0;
  const study = [
    profile.group_code,
    profile.course === null ? null : t("profile.course", { course: profile.course }),
  ].filter(Boolean);
  // Pure decoration from the shop (DF7): never changes a grade, an average or a place.
  const { theme, portfolio } = profile.cosmetics;
  const skin = skinOf(theme);

  return (
    // The owner's theme, for everyone who opens the page: only this page takes its colours.
    <div className="max-w-content" data-skin={skin ?? undefined}>
      {skin ? (
        <div
          aria-hidden="true"
          data-testid="profile-cover"
          className="mb-20 h-[72px] rounded-lg bg-grad-hero animate-grad-drift stack:h-[112px]"
        />
      ) : null}
      <div className="flex items-start gap-16 stack:gap-24">
        <Avatar
          name={name}
          photo={profile.photo}
          ring={frameRing(profile.cosmetics.frame)}
          className="w-[72px] stack:w-[112px]"
        />
        {/* Beside the photo a phone has room for a long surname only in a smaller size. */}
        <div className="min-w-0 flex-1 max-phone:[&_h1]:text-brand [&_h1]:[overflow-wrap:anywhere]">
          <PageHeader
            title={name}
            lede={
              <>
                <span className="font-semibold text-ink">{study.join(", ")}</span>
                {profile.department ? (
                  <span className="block">{profile.department.name}</span>
                ) : null}
                {profile.faculty ? <span className="block">{profile.faculty.name}</span> : null}
                {theme || portfolio ? (
                  <span className="mt-4 flex flex-wrap gap-x-12 gap-y-2 text-small">
                    {theme ? (
                      <span>{t("profile.cosmetics.theme", { name: itemName(t, theme) })}</span>
                    ) : null}
                    {portfolio ? (
                      <span>
                        {t("profile.cosmetics.portfolio", { name: itemName(t, portfolio) })}
                      </span>
                    ) : null}
                  </span>
                ) : null}
              </>
            }
            actions={
              own && !blank ? (
                <Button variant="secondary" onClick={onEdit}>
                  {t("profile.edit")}
                </Button>
              ) : null
            }
          />
        </div>
      </div>

      {blank ? (
        <div className="rounded-lg border border-line bg-surface">
          {own ? (
            <EmptyState
              title={t("profile.ownEmptyTitle")}
              text={t("profile.ownEmptyText")}
              action={<Button onClick={onEdit}>{t("profile.fill")}</Button>}
            />
          ) : (
            <EmptyState title={t("profile.aboutEmpty")} />
          )}
        </div>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-24 lg:grid-cols-[minmax(0,1fr)_19rem]">
          <div className="grid min-w-0 gap-24">
            {profile.about || own ? (
              <Panel title={t("profile.about")} padded>
                {profile.about ? (
                  <p className="max-w-measure [overflow-wrap:anywhere] text-pretty whitespace-pre-line">
                    {profile.about}
                  </p>
                ) : (
                  <p className="text-sub">{t("profile.aboutEmpty")}</p>
                )}
              </Panel>
            ) : null}
            {profile.projects.length > 0 || own ? (
              <Panel title={t("profile.projects")}>
                {profile.projects.length > 0 ? (
                  <ul className="divide-y divide-line">
                    {profile.projects.map((project, index) => (
                      <li key={index} className="grid gap-4 p-16">
                        <h3 className="font-semibold [overflow-wrap:anywhere]">{project.title}</h3>
                        {project.about ? (
                          <p className="max-w-measure [overflow-wrap:anywhere] text-pretty whitespace-pre-line text-sub">
                            {project.about}
                          </p>
                        ) : null}
                        {project.url ? (
                          <p>
                            <OutLink href={project.url}>{hostOf(project.url)}</OutLink>
                          </p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="p-16 text-sub">{t("profile.projectsEmpty")}</p>
                )}
              </Panel>
            ) : null}
          </div>
          {contacts.length > 0 || own ? (
            <Panel title={t("profile.contacts")} padded>
              {contacts.length > 0 ? (
                <dl className="grid gap-12">
                  {contacts.map(({ service, value, public: shown }) => (
                    <div key={service}>
                      <dt className="text-small text-sub">{t(`profile.service.${service}`)}</dt>
                      <dd>
                        <OutLink href={contactUrl(service, value)}>
                          {shownContact(service, value)}
                        </OutLink>
                        {shown ? null : (
                          <span className="block text-small text-sub">{t("profile.onlyYou")}</span>
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="text-sub">{t("profile.contactsEmpty")}</p>
              )}
            </Panel>
          ) : null}
        </div>
      )}
    </div>
  );
}
