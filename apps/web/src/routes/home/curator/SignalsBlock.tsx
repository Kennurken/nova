import { contactUrl, type SignalEntry } from "@nova/api-client";
import { Link } from "@tanstack/react-router";
import { useRef } from "react";
import { useLocale } from "../../../lib/i18n";
import { useAuth } from "../../../lib/useAuth";
import { buttonClass } from "../../../ui/Button";
import { Skeleton } from "../../../ui/States";
import { oneDecimal, StudentName } from "../../rating/parts";
import { HomeBlock } from "../HomeBlock";
import { useHomeLoad, useToday, type HomeApi } from "../useHomeLoad";
import { loadCurated } from "./data";
import { useRowsEntrance } from "./Stagger";

/** A public contact of the student to reach them through, `null` when they show none. */
type Contact = { service: "telegram" | "whatsapp"; value: string } | null;

interface SignalRow extends SignalEntry {
  group_code: string;
  contact: Contact;
}

function Skeletons() {
  return (
    <div className="grid gap-12">
      {[0, 1, 2].map((i) => (
        <div key={i} className="grid gap-8 rounded-md border border-line p-12">
          <Skeleton className="h-16 w-1/2" />
          <Skeleton className="h-12 w-1/3" />
        </div>
      ))}
    </div>
  );
}

/**
 * The public contact to reach a student through, their own choice (DF5): telegram first,
 * then whatsapp. `/profile` answers only what the caller may see, so a `null` here is
 * either "no such contact" or "kept private" — both get the same plain profile link.
 */
async function publicContact(api: HomeApi, studentId: string): Promise<Contact> {
  const profile = await api.profiles.get(studentId).catch(() => null);
  const telegram = profile?.contacts.telegram;
  if (telegram) return { service: "telegram", value: telegram.value };
  const whatsapp = profile?.contacts.whatsapp;
  if (whatsapp) return { service: "whatsapp", value: whatsapp.value };
  return null;
}

function Row({ row }: { row: SignalRow }) {
  const { t, locale } = useLocale();
  const value = (n: number) => oneDecimal(n, locale);
  return (
    <li className="grid gap-10 rounded-md border border-line p-12 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-16">
      <div className="min-w-0 grid gap-2">
        <StudentName entry={row} />
        <span className="text-small text-sub [overflow-wrap:anywhere]">{row.group_code}</span>
        <span className="text-small text-ink tabular-nums">
          {t("homeCurator.signals.change", {
            before: value(row.before),
            recent: value(row.recent),
          })}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-8">
        <span className="inline-flex items-center gap-4 rounded-sm border border-busy px-6 py-2 text-small font-semibold text-busy">
          {t("homeCurator.signals.drop", { drop: value(row.drop) })}
        </span>
        {row.contact ? (
          <a
            href={contactUrl(row.contact.service, row.contact.value)}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className={buttonClass("secondary")}
          >
            {t("homeCurator.signals.write", {
              service: t(`profile.service.${row.contact.service}`),
            })}
          </a>
        ) : (
          <Link
            to="/students/$studentId"
            params={{ studentId: row.student_id }}
            className={buttonClass("secondary")}
          >
            {t("profile.open")}
          </Link>
        )}
      </div>
    </li>
  );
}

/**
 * Early signal (DF9): students of the curated groups whose recent average fell, biggest
 * drop first, with the one-press way to reach them their own profile already offers.
 * Hidden outright with no signal anywhere, rather than an empty-state card: an "all is
 * fine" block would compete for attention with the ones that actually need it.
 */
export function SignalsBlock({ index, className }: { index: number; className: string }) {
  const { t } = useLocale();
  const { me } = useAuth();
  const { iso } = useToday();
  const list = useRef<HTMLUListElement>(null);
  useRowsEntrance(list);
  const meId = me?.id ?? "";
  const load = useHomeLoad(
    async (api): Promise<SignalRow[]> => {
      const { groups, term } = await loadCurated(api, meId, iso);
      if (!term || groups.length === 0) return [];
      const perGroup = await Promise.all(groups.map((g) => api.ratings.signals(g.id, term.id)));
      const flat = perGroup.flatMap((out) =>
        out.entries.map((entry) => ({ ...entry, group_code: out.group_code })),
      );
      const withContact = await Promise.all(
        flat.map(async (row) => ({ ...row, contact: await publicContact(api, row.student_id) })),
      );
      return withContact.sort(
        (a, b) => b.drop - a.drop || (a.full_name ?? "").localeCompare(b.full_name ?? ""),
      );
    },
    [meId, iso],
  );

  // No skeleton flash for the common case (nothing to report): only once loading settles
  // with an empty list does the block disappear instead of ever having shown a card.
  if (load.state === "ready" && (load.data?.length ?? 0) === 0) return null;

  return (
    <HomeBlock
      index={index}
      title={t("homeCurator.signals.title")}
      state={load.state}
      onRetry={load.retry}
      skeleton={<Skeletons />}
      className={className}
    >
      <ul ref={list} className="grid gap-12">
        {load.data?.map((row) => (
          <Row key={row.student_id} row={row} />
        ))}
      </ul>
    </HomeBlock>
  );
}
