import type { ProjectOut } from "@nova/api-client";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { initialsOf } from "../../ui/Avatar";
import type { Look } from "../shop/catalog";
import { OutLink } from "./contact";

const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");

/** A project has no picture of its own: its initials stand on the plate that carries room numbers. */
function Cover({ title, className }: { title: string; className: string }) {
  return (
    <span
      aria-hidden="true"
      translate="no"
      className={cx(
        "@container grid place-items-center bg-plate font-extrabold text-on-plate",
        className,
      )}
    >
      <span className="text-[22cqw] leading-none tracking-[-0.03em]">{initialsOf(title)}</span>
    </span>
  );
}

function Words({
  project,
  titleClass = "",
  onGrad = false,
}: {
  project: ProjectOut;
  titleClass?: string;
  onGrad?: boolean;
}) {
  return (
    <>
      <h3 className={cx("font-semibold [overflow-wrap:anywhere]", titleClass)}>{project.title}</h3>
      {project.about ? (
        <p
          className={cx(
            "max-w-measure [overflow-wrap:anywhere] text-pretty whitespace-pre-line",
            onGrad ? "text-on-grad" : "text-sub",
          )}
        >
          {project.about}
        </p>
      ) : null}
      {project.url ? (
        <p>
          <OutLink href={project.url} onGrad={onGrad}>
            {hostOf(project.url)}
          </OutLink>
        </p>
      ) : null}
    </>
  );
}

/**
 * The student's work in the look they wear from the shop (DSN-111). The looks differ in
 * composition only: colours belong to the theme, so any look goes with any theme. Every
 * look shows the same projects, in the same order, with the same words.
 */
export function Projects({ projects, look }: { projects: ProjectOut[]; look: Look | null }) {
  const { t } = useLocale();

  if (look === "minimal") {
    return (
      <ul data-look={look} className="grid gap-32">
        {projects.map((project, index) => (
          <li key={index} className="grid gap-6">
            <Words project={project} titleClass="text-brand" />
          </li>
        ))}
      </ul>
    );
  }

  if (look === "grid") {
    return (
      <ul data-look={look} className="grid gap-16 sm:grid-cols-2 lg:grid-cols-3">
        {projects.map((project, index) => (
          <li
            key={index}
            className="min-w-0 overflow-hidden rounded-lg border border-line bg-surface"
          >
            <Cover title={project.title} className="aspect-[16/9]" />
            <div className="grid gap-4 p-16">
              <Words project={project} />
            </div>
          </li>
        ))}
      </ul>
    );
  }

  if (look === "magazine") {
    const [lead, ...rest] = projects;
    return (
      <ul
        data-look={look}
        className={cx(
          "grid gap-24",
          rest.length > 0 && "lg:grid-cols-[minmax(0,5fr)_minmax(0,3fr)]",
        )}
      >
        {lead ? (
          <li
            className="grid min-h-[260px] min-w-0 content-end gap-10 rounded-lg bg-grad-hero p-24 text-on-grad lg:min-h-[360px]"
            // The lead stands beside all the others, however many there are.
            style={{ gridRow: `span ${Math.max(rest.length, 1)}` }}
          >
            <Words project={lead} titleClass="text-headline text-balance" onGrad />
          </li>
        ) : null}
        {rest.map((project, index) => (
          <li key={index} className="grid min-w-0 content-start gap-4 border-t-2 border-ink pt-12">
            <Words project={project} titleClass="text-lead" />
          </li>
        ))}
      </ul>
    );
  }

  if (look === "gallery") {
    return (
      // Focusable, so the arrow keys scroll it without a mouse or a finger.
      <div
        data-look={look}
        role="region"
        aria-label={t("profile.projects")}
        tabIndex={0}
        className="overflow-x-auto overscroll-x-contain rounded-lg pb-12 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal"
      >
        <ul className="flex snap-x snap-mandatory gap-16">
          {projects.map((project, index) => (
            <li
              key={index}
              className={cx(
                "shrink-0 snap-start overflow-hidden rounded-lg border border-line bg-surface",
                projects.length > 1 ? "w-[86%] lg:w-[72%]" : "w-full",
              )}
            >
              <Cover title={project.title} className="aspect-[2/1] lg:aspect-[3/1]" />
              <div className="grid gap-6 p-20">
                <Words project={project} titleClass="text-brand" />
              </div>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
      {projects.map((project, index) => (
        <li key={index} className="grid gap-4 p-16">
          <Words project={project} />
        </li>
      ))}
    </ul>
  );
}
