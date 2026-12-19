import type { GroupOut, MemberOut, StudentOut } from "@nova/api-client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { structureApi, studentsApi } from "../../lib/authStore";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { Avatar } from "../../ui/Avatar";
import { PageHeader } from "../../ui/PageHeader";
import { EmptyState, ErrorState, Skeleton } from "../../ui/States";
import { TextField } from "../../ui/TextField";
import { frameRing } from "../shop/catalog";
import { ALL_GROUPS } from "./links";
import { StudentCard, type CardTab } from "./StudentCard";
import { useFaces, type Face } from "./useFaces";

/** Server search across all groups starts at this many characters. */
const MIN_QUERY = 2;

/** One row of the list: a member of the open group or a search hit. */
interface Row {
  id: string;
  name: string;
  login: string | null;
  groupCode?: string;
}

export interface StudentsProps {
  /** Group from the URL (`?group=<id>` or `all`), read once on mount. Unknown ids fall back. */
  initialGroup?: string | undefined;
  /** Called when the shown group changes (`all` for all groups), to write it back to the URL. */
  onGroupChange?: (groupId: string | undefined) => void;
  /** Open card from the URL (`?student=<id>`); follows the URL on Back and Forward. */
  student?: string | undefined;
  /** Called when a card opens or closes; `back` when the card's own back button closed it. */
  onStudentChange?: (studentId: string | undefined, how: "open" | "back") => void;
  /**
   * The person may search students and open their cards (`students:search`: the curator,
   * the dean's office, the rectorate, the admin). Without it the screen is a roster only:
   * no "all my groups" search and no card, as the API would refuse both.
   */
  canSearch?: boolean;
  /** The signed-in student's id: the roster is their own group, without a group picker. */
  classmatesOf?: string | undefined;
  /** Wraps a name in a link to the student's profile (DF5). Without it names are text. */
  profileLink?: ((studentId: string, name: ReactNode) => ReactNode) | undefined;
}

const matches = (row: Row, text: string) =>
  row.name.toLowerCase().includes(text) || (row.login?.toLowerCase().includes(text) ?? false);

function memberRow(member: MemberOut): Row {
  return { id: member.id, name: member.full_name ?? member.login ?? "", login: member.login };
}

function hitRow(student: StudentOut): Row {
  return {
    id: student.id,
    name: student.full_name ?? student.login,
    login: student.login,
    groupCode: student.group_code,
  };
}

type Members = { groupId: string; rows: Row[] } | { groupId: string; error: true };

/** The open group's roster, kept per group id so a switch never shows the old list as new. */
function useMembers(groupId: string | undefined) {
  const { locale } = useLocale();
  const [members, setMembers] = useState<Members | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!groupId) return;
    let cancelled = false;
    structureApi.listMembers(groupId).then(
      (rows) => {
        if (!cancelled) setMembers({ groupId, rows: rows.map(memberRow) });
      },
      () => {
        if (!cancelled) setMembers({ groupId, error: true });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [groupId, attempt, locale]);
  const current = members?.groupId === groupId ? members : null;
  return {
    rows: current && "rows" in current ? current.rows : null,
    error: current !== null && "error" in current,
    retry: () => {
      setMembers(null);
      setAttempt((n) => n + 1);
    },
  };
}

type Hits = { text: string; rows: Row[] } | { text: string; error: true };

/** Server search across all my groups, debounced; null until the query is long enough. */
function useSearch(text: string, enabled: boolean) {
  const { locale } = useLocale();
  const [hits, setHits] = useState<Hits | null>(null);
  const [attempt, setAttempt] = useState(0);
  const active = enabled && text.length >= MIN_QUERY;
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      studentsApi.search({ q: text }).then(
        (rows) => {
          if (!cancelled) setHits({ text, rows: rows.map(hitRow) });
        },
        () => {
          if (!cancelled) setHits({ text, error: true });
        },
      );
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [active, text, attempt, locale]);
  // While a new query is in flight the last answer stays, so the list does not flash.
  return {
    active,
    rows: active && hits && "rows" in hits ? hits.rows : null,
    error: active && hits?.text === text && "error" in hits,
    retry: () => {
      setHits(null);
      setAttempt((n) => n + 1);
    },
  };
}

/** The face beside a name in the list. The name is said next to it, so it stays silent. */
function RowAvatar({ name, face }: { name: string; face: Face }) {
  return (
    <span aria-hidden="true" className="w-[40px] shrink-0">
      <Avatar name={name} photo={face.photo} ring={frameRing(face.frame)} className="w-full" />
    </span>
  );
}

function ListSkeleton() {
  return (
    <ul aria-hidden="true" className="grid gap-4 p-4">
      {["a", "b", "c", "d", "e"].map((key) => (
        <li key={key} className="flex items-center gap-12 px-12 py-8">
          <Skeleton className="size-[40px] shrink-0 rounded-lg" />
          <div className="grid flex-1 gap-6">
            <Skeleton className="h-16 w-3/4" />
            <Skeleton className="h-12 w-1/3" />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function Students({
  initialGroup,
  onGroupChange,
  student,
  onStudentChange,
  canSearch = true,
  classmatesOf,
  profileLink = (_id, name) => name,
}: StudentsProps = {}) {
  const { t, locale } = useLocale();
  const [groups, setGroups] = useState<GroupOut[] | null>(null);
  const [groupsFailed, setGroupsFailed] = useState(false);
  const [groupsAttempt, setGroupsAttempt] = useState(0);
  const [groupChoice, setGroupChoice] = useState<string | undefined>(initialGroup);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<CardTab>("grades");

  // The open card follows the URL (Back, Forward); without a router it lives here.
  const fromUrl = canSearch ? student : undefined;
  const [selected, setSelected] = useState<string | undefined>(fromUrl);
  const [seenStudent, setSeenStudent] = useState(fromUrl);
  if (fromUrl !== seenStudent) {
    setSeenStudent(fromUrl);
    setSelected(fromUrl);
  }

  useEffect(() => {
    let cancelled = false;
    structureApi.listGroups().then(
      (rows) => {
        if (!cancelled) setGroups(rows);
      },
      () => {
        if (!cancelled) setGroupsFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [groupsAttempt, locale]);

  // A known group from the link, "all", or else the first group: never an empty screen.
  const allMode = canSearch && groupChoice === ALL_GROUPS && (groups?.length ?? 0) > 0;
  const openGroup = allMode
    ? undefined
    : (groups?.find((group) => group.id === groupChoice) ?? groups?.[0]);
  const shownGroup = allMode ? ALL_GROUPS : openGroup?.id;
  useEffect(() => {
    if (groups) onGroupChange?.(shownGroup);
  }, [groups, shownGroup, onGroupChange]);

  const text = query.trim().toLowerCase();
  const members = useMembers(openGroup?.id);
  const faceOf = useFaces(openGroup?.id);
  const search = useSearch(query.trim(), allMode);

  const rows: Row[] | null = allMode
    ? search.rows
    : members.rows && (text ? members.rows.filter((row) => matches(row, text)) : members.rows);
  const listError = allMode ? search.error : members.error;

  // Focus: opening a card on a narrow screen hides the list, so focus moves to the
  // card's name; closing it returns focus to the row it came from.
  const heading = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const lastOpened = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (selected) {
      lastOpened.current = selected;
      if (list.current && list.current.offsetParent === null) heading.current?.focus();
      return;
    }
    const back = lastOpened.current;
    if (back) document.getElementById(`student-row-${back}`)?.focus();
  }, [selected]);

  function open(id: string) {
    setSelected(id);
    onStudentChange?.(id, "open");
  }
  function back() {
    setSelected(undefined);
    onStudentChange?.(undefined, "back");
  }

  const title = t(classmatesOf ? "nav.classmates" : "students.title");
  const lede = canSearch
    ? t("students.lede")
    : !classmatesOf
      ? t("students.ledeRoster")
      : openGroup
        ? [
            t("students.mates.group", { group: openGroup.code }),
            openGroup.curator?.full_name
              ? t("students.mates.curator", { name: openGroup.curator.full_name })
              : "",
          ].join(" ")
        : undefined;
  const scopeName = allMode ? t("students.allGroups") : (openGroup?.code ?? "");
  const emptyTitle = text
    ? allMode
      ? t("students.noResults")
      : t("students.noMatchesInGroup", { group: scopeName })
    : t("students.membersEmpty");

  let listBody;
  if (listError) {
    listBody = (
      <ErrorState
        title={t("students.loadError")}
        onRetry={allMode ? search.retry : members.retry}
      />
    );
  } else if (allMode && !search.active) {
    listBody = (
      <EmptyState title={t("students.searchPromptAll")} text={t("students.searchPromptAllText")} />
    );
  } else if (rows === null) {
    listBody = <ListSkeleton />;
  } else if (rows.length === 0) {
    listBody = (
      <EmptyState title={emptyTitle} text={text ? t("students.noResultsText") : undefined} />
    );
  } else {
    listBody = (
      <ul className="grid gap-2 p-4">
        {rows.map((row) => {
          const current = row.id === selected;
          const meta = [row.login, row.groupCode].filter(Boolean).join(" · ");
          // A card opens only where the API shows it: logins visible in this group.
          if (!canSearch || row.login === null) {
            return (
              <li key={row.id} className="flex min-w-0 items-center gap-12 px-12 py-8">
                <RowAvatar name={row.name} face={faceOf(row.id)} />
                <span className="grid min-w-0 gap-2">
                  <span className="font-medium [overflow-wrap:anywhere]">
                    {profileLink(row.id, row.name)}
                    {row.id === classmatesOf ? (
                      <span className="ml-8 rounded-sm bg-signal-tint px-6 py-2 text-small text-signal">
                        {t("students.mates.you")}
                      </span>
                    ) : null}
                  </span>
                  {meta ? (
                    <span className="text-small text-sub [overflow-wrap:anywhere]">{meta}</span>
                  ) : null}
                </span>
              </li>
            );
          }
          return (
            <li key={row.id}>
              <button
                type="button"
                id={`student-row-${row.id}`}
                aria-current={current ? "true" : undefined}
                onClick={() => open(row.id)}
                className={cx(
                  "flex w-full min-w-0 items-center gap-12 rounded-sm border-l-2 px-12 py-8 text-left transition-colors duration-state touch:min-h-tap",
                  current ? "border-signal bg-signal-tint" : "border-transparent hover:bg-paper",
                )}
              >
                <RowAvatar name={row.name} face={faceOf(row.id)} />
                <span className="grid min-w-0 gap-2">
                  <span className="font-medium [overflow-wrap:anywhere]">{row.name}</span>
                  {meta ? (
                    <span className="text-small text-sub [overflow-wrap:anywhere]">{meta}</span>
                  ) : null}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    );
  }

  if (groupsFailed) {
    return (
      <>
        <PageHeader title={title} lede={lede} />
        <ErrorState
          title={t("students.loadError")}
          onRetry={() => {
            setGroupsFailed(false);
            setGroupsAttempt((n) => n + 1);
          }}
        />
      </>
    );
  }

  if (groups !== null && groups.length === 0) {
    return (
      <>
        <PageHeader title={title} lede={lede} />
        <div className="max-w-content rounded-lg border border-line bg-surface">
          <EmptyState
            title={classmatesOf ? t("homeStudent.study.emptyTitle") : t("students.noGroups")}
            text={classmatesOf ? t("students.mates.noGroupText") : t("students.noGroupsText")}
          />
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader title={title} lede={lede} />
      <div className="@container/students max-w-content">
        <div
          className={cx(
            "grid grid-cols-[minmax(0,1fr)] gap-20",
            canSearch
              ? "@min-[56rem]/students:grid-cols-[minmax(16rem,22rem)_minmax(0,1fr)] @min-[56rem]/students:items-start"
              : "max-w-[40rem]",
          )}
        >
          <div
            ref={list}
            className={cx(
              "min-w-0 gap-16",
              selected ? "hidden @min-[56rem]/students:grid" : "grid",
            )}
          >
            <div
              role="group"
              aria-label={t("students.groupsLabel")}
              hidden={classmatesOf !== undefined}
              className={classmatesOf ? "hidden" : "flex flex-wrap gap-8"}
            >
              {groups === null
                ? ["a", "b", "c"].map((key) => (
                    <Skeleton key={key} className="h-control w-[88px] rounded-sm" />
                  ))
                : [
                    ...groups.map((group) => ({ id: group.id, label: group.code })),
                    ...(canSearch ? [{ id: ALL_GROUPS, label: t("students.allGroups") }] : []),
                  ].map((chip) => {
                    const pressed = chip.id === shownGroup;
                    return (
                      <button
                        key={chip.id}
                        type="button"
                        aria-pressed={pressed}
                        onClick={() => setGroupChoice(chip.id)}
                        className={cx(
                          "min-h-control rounded-sm border px-12 text-small font-semibold transition-colors duration-state touch:min-h-tap",
                          pressed
                            ? "border-signal bg-signal-tint text-ink"
                            : "border-line bg-surface text-sub hover:border-line-strong hover:text-ink",
                        )}
                      >
                        {chip.label}
                      </button>
                    );
                  })}
            </div>

            <TextField
              label={t(classmatesOf ? "students.mates.searchLabel" : "students.searchLabel")}
              hint={
                allMode
                  ? t("students.searchHintAll")
                  : t("students.searchHintGroup", { group: scopeName })
              }
              type="search"
              name="student-search"
              autoComplete="off"
              spellCheck={false}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />

            {/* Filtering changes the list under the field: say how many are left. */}
            <p role="status" className="sr-only">
              {text && rows ? t("students.found", { count: rows.length }) : ""}
            </p>
            <section
              aria-label={t("students.listLabel", { scope: scopeName })}
              aria-busy={rows === null && !listError}
              className="min-w-0 rounded-lg border border-line bg-surface"
            >
              {listBody}
            </section>
          </div>

          {selected ? (
            <StudentCard
              studentId={selected}
              tab={tab}
              onTab={setTab}
              onBack={back}
              headingRef={heading}
              profileLink={profileLink(selected, t("profile.open"))}
            />
          ) : canSearch ? (
            <div className="hidden rounded-lg border border-dashed border-line @min-[56rem]/students:block">
              <EmptyState title={t("students.pickTitle")} text={t("students.pickText")} />
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}
