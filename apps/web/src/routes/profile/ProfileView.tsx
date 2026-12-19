import { contactUrl, SERVICES, type ProfileOut } from "@nova/api-client";
import { useLocale } from "../../lib/i18n";
import { skinOf } from "../../lib/skin";
import { Avatar } from "../../ui/Avatar";
import { Button } from "../../ui/Button";
import { PageHeader } from "../../ui/PageHeader";
import { Panel } from "../../ui/Panel";
import { EmptyState } from "../../ui/States";
import { frameRing, itemName, lookOf } from "../shop/catalog";
import { OutLink, shownContact } from "./contact";
import { Projects } from "./Projects";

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
  const look = lookOf(portfolio);
  // Covers and the carousel need the whole width; the plain list and "minimal" read as a column.
  const wide = look !== null && look !== "minimal";

  const projects =
    profile.projects.length > 0 || own ? (
      <section className="min-w-0">
        <h2 className="mb-10 text-section-title font-bold">{t("profile.projects")}</h2>
        {profile.projects.length > 0 ? (
          <Projects projects={profile.projects} look={look} />
        ) : (
          <p className="rounded-lg border border-line bg-surface p-16 text-sub">
            {t("profile.projectsEmpty")}
          </p>
        )}
      </section>
    ) : null;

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
        <div className="grid grid-cols-[minmax(0,1fr)] gap-24">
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
              {wide ? null : projects}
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
                            <span className="block text-small text-sub">
                              {t("profile.onlyYou")}
                            </span>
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
          {wide ? projects : null}
        </div>
      )}
    </div>
  );
}
