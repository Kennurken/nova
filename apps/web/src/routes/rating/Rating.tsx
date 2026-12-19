import type { GroupOut, GroupRatingOut, RatingEntry, TermOut } from "@nova/api-client";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { themeArt } from "../../lib/themeArt";
import { buttonClass } from "../../ui/Button";
import { PageHeader } from "../../ui/PageHeader";
import { RatingSkeleton } from "../../ui/PageSkeletons";
import { Panel } from "../../ui/Panel";
import { Select } from "../../ui/Select";
import { EmptyState, ErrorState } from "../../ui/States";
import { currentTerm } from "../home/term";
import { useHomeLoad, useToday } from "../home/useHomeLoad";
import type { RatingSearch } from "./links";
import { AttentionMark, oneDecimal, StudentName } from "./parts";
import { PlacedAvatar } from "./PlacedAvatar";
import { Podium } from "./Podium";

/** A student's own result: the place, the average, and the mark if there is one. */
function OwnPlace({ entry, rating }: { entry: RatingEntry; rating: GroupRatingOut }) {
  const { t, locale } = useLocale();
  const art = themeArt(entry.theme);
  const label = cx("text-small", art ? "text-on-grad" : "text-sub");
  return (
    <section
      aria-label={t("rating.yours")}
      data-theme={art ? "dark" : undefined}
      style={art ?? undefined}
      className={cx(
        "grid max-w-[44rem] gap-12 rounded-lg border border-line p-16 stack:p-20",
        art ? "text-on-grad" : "bg-surface",
      )}
    >
      {entry.place === null ? (
        <p>{t("rating.waitingYours", { min: rating.min_grades })}</p>
      ) : (
        <div className="flex items-center gap-20">
          <PlacedAvatar entry={entry} className="w-[56px]" />
          <dl className="flex flex-wrap gap-x-48 gap-y-12">
            <div>
              <dt className={label}>{t("rating.yours")}</dt>
              <dd className="text-page-title font-bold tabular-nums">
                {t("rating.yoursOf", { place: entry.place, total: rating.entries.length })}
              </dd>
            </div>
            <div>
              <dt className={label}>{t("homeStudent.average")}</dt>
              <dd className="text-page-title font-bold tabular-nums">
                {oneDecimal(entry.average ?? 0, locale)}
              </dd>
            </div>
          </dl>
        </div>
      )}
      {entry.attention ? (
        <div className="grid justify-items-start gap-12 border-t border-line pt-12">
          <AttentionMark />
          <p>{t("rating.attentionYours", { limit: rating.attention_below })}</p>
          <Link to="/grades" className={buttonClass("secondary")}>
            {t("rating.openJournal")}
          </Link>
        </div>
      ) : null}
    </section>
  );
}

/** One of the people below the podium. Without a result (hidden from a classmate) only the name. */
function Row({ entry, min }: { entry: RatingEntry; min: number }) {
  const { t, locale } = useLocale();
  const art = themeArt(entry.theme);
  return (
    <li
      data-theme={art ? "dark" : undefined}
      style={art ?? undefined}
      className={cx(
        // Tall enough for the art to be a picture and not a stripe, the same for every row.
        "relative flex min-h-[68px] items-center gap-12 rounded-md border px-12 py-8 transition-colors duration-state",
        art
          ? "border-line-strong text-on-grad hover:border-on-grad"
          : "border-line bg-surface hover:border-line-strong",
      )}
    >
      {entry.place === null ? null : (
        <span
          className={cx(
            "w-28 shrink-0 text-right text-lead font-bold tabular-nums",
            art ? "text-on-grad" : "text-sub",
          )}
        >
          <span aria-hidden="true">{entry.place}</span>
          <span className="sr-only">{t("rating.place", { place: entry.place })}</span>
        </span>
      )}
      <PlacedAvatar entry={entry} className="w-[40px]" />
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-12 gap-y-4">
        <StudentName entry={entry} onArt={art !== null} />
        {entry.attention ? <AttentionMark /> : null}
        {entry.place === null && !entry.hidden ? (
          <span className={cx("text-small", art ? "text-on-grad" : "text-sub")}>
            {t("rating.waiting", { min })}
          </span>
        ) : null}
      </span>
      {entry.average === null ? null : (
        <span className="text-lead font-bold tabular-nums">
          <span className="sr-only">{t("homeStudent.average")}: </span>
          {oneDecimal(entry.average, locale)}
        </span>
      )}
    </li>
  );
}

export interface RatingProps {
  /** Group and term from the URL; unknown ids fall back to the first group and the running term. */
  initial?: RatingSearch;
  onSelectionChange?: (next: RatingSearch) => void;
  /** The signed-in student's id: their own place comes first, there is no group to pick. */
  studentId?: string | undefined;
}

interface Data {
  groups: GroupOut[];
  terms: TermOut[];
  group: GroupOut | undefined;
  term: TermOut | undefined;
  rating: GroupRatingOut | null;
}

/**
 * The rating of a group by the average of a term (DF6): the podium, then everyone else.
 * A student sees the podium and their own place; the API sends nothing about the others.
 */
export function Rating({ initial = {}, onSelectionChange, studentId }: RatingProps) {
  const { t, locale } = useLocale();
  const today = useToday();
  const [choice, setChoice] = useState(initial);
  const load = useHomeLoad<Data>(
    async (api) => {
      const [groups, terms] = await Promise.all([
        api.structure.listGroups(),
        api.structure.listTerms({ on: today.iso }),
      ]);
      const group = groups.find((g) => g.id === choice.group) ?? groups[0];
      const term = terms.find((candidate) => candidate.id === choice.term) ?? currentTerm(terms);
      const rating = group && term ? await api.ratings.group(group.id, term.id) : null;
      return { groups, terms, group, term, rating };
    },
    [choice.group, choice.term, today.iso],
  );

  // The pickers stay in place while another group loads under them.
  const [known, setKnown] = useState<Data | null>(null);
  if (load.data && load.data !== known) setKnown(load.data);

  // The podium rises once per visit: a change of group must be quick to read.
  const risen = useRef(false);
  const [rise, setRise] = useState(true);
  const shown = load.data?.rating != null;
  useEffect(() => {
    if (shown) risen.current = true;
    else if (risen.current) setRise(false);
  }, [shown]);

  function pick(next: RatingSearch) {
    const merged = { ...choice, ...next };
    setChoice(merged);
    onSelectionChange?.(merged);
  }

  const { rating } = load.data ?? {};
  let body;
  if (load.state === "error") {
    body = (
      <Panel>
        <ErrorState title={t("rating.loadError")} onRetry={load.retry} />
      </Panel>
    );
  } else if (!load.data) {
    body = <RatingSkeleton />;
  } else if (!load.data.group) {
    body = (
      <Panel>
        <EmptyState
          title={studentId ? t("homeStudent.study.emptyTitle") : t("students.noGroups")}
          text={studentId ? t("students.mates.noGroupText") : t("students.noGroupsText")}
        />
      </Panel>
    );
  } else if (!rating) {
    body = (
      <Panel>
        <EmptyState title={t("rating.noTermTitle")} />
      </Panel>
    );
  } else {
    const me = rating.entries.find((entry) => entry.student_id === studentId);
    const podium = rating.entries.filter((entry) => entry.podium);
    const collator = new Intl.Collator(locale);
    const rest = rating.entries.filter((entry) => !entry.podium && entry !== me);
    // Hidden rows carry no place: keep them in the alphabet of the interface.
    if (me) {
      rest.sort((a, b) => collator.compare(a.full_name ?? "", b.full_name ?? ""));
    }
    // Classmates come in the alphabet, not by place: only the staff list is an ordered one.
    const List = me ? "ul" : "ol";
    const low = rating.entries.filter((entry) => entry.attention).length;
    const nobody = rating.entries.every((entry) => entry.place === null && !entry.hidden);
    body =
      nobody || (me && podium.length === 0 && me.place === null) ? (
        <Panel>
          <EmptyState
            title={t("rating.emptyTitle")}
            text={t("rating.emptyText", { min: rating.min_grades })}
          />
        </Panel>
      ) : (
        <div className="grid max-w-content gap-28">
          {me ? <OwnPlace entry={me} rating={rating} /> : null}
          {podium.length > 0 ? (
            <section>
              <h2 className="sr-only">{t("rating.podium")}</h2>
              <Podium entries={podium} me={studentId} rise={rise} />
            </section>
          ) : null}
          {rest.length > 0 ? (
            <section>
              <div className="mb-10 flex flex-wrap items-baseline justify-between gap-x-16 gap-y-4">
                <h2 className="text-section-title font-bold">
                  {t(me ? "nav.classmates" : "rating.rest")}
                </h2>
                {!me && low > 0 ? (
                  <p className="text-small text-busy">
                    {t("rating.attentionCount", { limit: rating.attention_below, count: low })}
                  </p>
                ) : null}
              </div>
              <List
                className={cx(
                  "grid gap-8 lg:gap-x-12",
                  me ? "phone:grid-cols-2 lg:grid-cols-3" : "lg:grid-cols-2",
                )}
              >
                {rest.map((entry) => (
                  <Row key={entry.student_id} entry={entry} min={rating.min_grades} />
                ))}
              </List>
            </section>
          ) : null}
        </div>
      );
  }

  return (
    <>
      <PageHeader
        title={t("rating.title")}
        lede={
          studentId
            ? t("rating.ledeStudent")
            : t("rating.lede", { min: rating?.min_grades ?? known?.rating?.min_grades ?? 3 })
        }
        actions={
          known ? (
            <>
              {!studentId && known.groups.length > 1 ? (
                <Select
                  label={t("grades.groupLabel")}
                  value={choice.group ?? known.group?.id ?? ""}
                  onChange={(event) => pick({ group: event.target.value })}
                  options={known.groups.map((group) => ({ value: group.id, label: group.code }))}
                  placeholder={false}
                />
              ) : null}
              {known.terms.length > 1 ? (
                <Select
                  label={t("grades.termLabel")}
                  value={choice.term ?? known.term?.id ?? ""}
                  onChange={(event) => pick({ term: event.target.value })}
                  options={known.terms.map((term) => ({ value: term.id, label: term.name }))}
                  placeholder={false}
                />
              ) : null}
            </>
          ) : undefined
        }
      />
      {body}
    </>
  );
}
