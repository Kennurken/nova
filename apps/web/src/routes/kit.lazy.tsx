import { LOCALES, type Locale } from "@nova/i18n";
import { createLazyRoute } from "@tanstack/react-router";
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { cx } from "../lib/cx";
import { useLocale, type Translate } from "../lib/i18n";
import { animate, staggerDelay, useReducedMotion, withViewTransition } from "../lib/motion";
import { THEME_PREFERENCES, type ThemePreference } from "../lib/prefs";
import { useTheme } from "../lib/theme";
import { Button, type ButtonVariant } from "../ui/Button";
import { Checkbox } from "../ui/Checkbox";
import { DataTable, type Column } from "../ui/DataTable";
import { PageHeader } from "../ui/PageHeader";
import { Panel } from "../ui/Panel";
import { Reveal } from "../ui/Reveal";
import { RoomPlate } from "../ui/RoomPlate";
import { Select } from "../ui/Select";
import { EmptyState, ErrorState, LoadingState } from "../ui/States";
import { StatusChip, type RoomStatus } from "../ui/StatusChip";
import { TextField } from "../ui/TextField";

export const Route = createLazyRoute("/app/_kit")({ component: Kit });

/* Sample data. Names are realistic for Kazakhstan; none of them is a real student. */

interface StudentRow {
  id: string;
  name: string;
  group: string | null;
  score: number | null;
  attendance: number | null;
}

const STUDENTS: readonly StudentRow[] = [
  { id: "1", name: "Айгерім Сейітова", group: "ИС-23-1", score: 87, attendance: 96 },
  { id: "2", name: "Даниял Оспанов", group: "ИС-23-1", score: 64, attendance: 81 },
  { id: "3", name: "Мадина Жақсылықова", group: "ИС-23-2", score: 92, attendance: 100 },
  { id: "4", name: "Тимур Ким", group: "ИС-23-2", score: 48, attendance: 67 },
];

const STUDENTS_WORST: readonly StudentRow[] = [
  {
    id: "w1",
    name: "Әбдіқадырова Гүлназым Нұрсұлтанқызы-Сейфуллина",
    group: "Ақпараттық жүйелер ИС-23-04к (кешкі бөлім, қашықтан оқыту)",
    score: null,
    attendance: null,
  },
  { id: "w2", name: "Ли Ян", group: null, score: 100, attendance: 0 },
  {
    id: "w3",
    name: "Жұмабайұлы Нұрмұхаммед Қайыржанұлы",
    group: "ИС-23-1",
    score: 0,
    attendance: 100,
  },
];

const GROUPS = [
  { value: "is-23-1", label: "ИС-23-1" },
  { value: "is-23-2", label: "ИС-23-2" },
  { value: "vt-22-3", label: "ВТ-22-3" },
];

const GROUPS_WORST = [
  { value: "long", label: "Ақпараттық жүйелер ИС-23-04к (кешкі бөлім, қашықтан оқыту)" },
  ...GROUPS,
];

interface Lesson {
  room: string;
  teacher: string;
  group: string;
  start: string;
  end: string;
  status: RoomStatus;
  current?: boolean;
}

const LESSONS: readonly Lesson[] = [
  {
    room: "312",
    teacher: "Ержан Төлеуов",
    group: "ИС-23-1",
    start: "10:40",
    end: "12:10",
    status: "busy",
    current: true,
  },
  {
    room: "118",
    teacher: "Сәуле Әлімова",
    group: "ИС-23-1",
    start: "12:40",
    end: "14:10",
    status: "soon",
  },
  {
    room: "405",
    teacher: "Олег Пак",
    group: "ИС-23-2",
    start: "14:20",
    end: "15:50",
    status: "free",
  },
];

const LESSONS_WORST: readonly Lesson[] = [
  {
    room: "А-1204Б",
    teacher: "Нұрмұхамбетова Ақмарал Бауыржанқызы",
    group: "Ақпараттық жүйелер ИС-23-04к (кешкі бөлім)",
    start: "08:00",
    end: "21:50",
    status: "busy",
    current: true,
  },
  { room: "7", teacher: "Ли Ян", group: "ИС-1", start: "09:00", end: "09:50", status: "free" },
];

const LOCALE_NAME: Record<Locale, string> = { kk: "Қазақша", ru: "Русский", en: "English" };

/* Building blocks of the page. */

function Swatch({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 content-start justify-items-start gap-6">
      <span className="text-small text-sub">{label}</span>
      {children}
    </div>
  );
}

function Row({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-start gap-x-24 gap-y-16">{children}</div>;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Panel title={title} padded>
      <div className="grid gap-20">{children}</div>
    </Panel>
  );
}

function ButtonsSection({ t, worst }: { t: Translate; worst: boolean }) {
  const variants: { variant: ButtonVariant; label: string }[] = [
    { variant: "primary", label: t("kit.sample.saveGrades") },
    { variant: "secondary", label: t("kit.sample.exportSheet") },
    { variant: "quiet", label: t("kit.sample.reset") },
  ];
  return (
    <Section title={t("kit.section.buttons")}>
      {variants.map(({ variant, label }) => {
        const text = worst ? t("kit.long.button") : label;
        return (
          <Row key={variant}>
            <Swatch label={t("kit.state.default")}>
              <Button variant={variant}>{text}</Button>
            </Swatch>
            <Swatch label={t("kit.state.disabled")}>
              <Button variant={variant} disabled>
                {text}
              </Button>
            </Swatch>
            <Swatch label={t("kit.state.loading")}>
              <Button variant={variant} loading>
                {text}
              </Button>
            </Swatch>
          </Row>
        );
      })}
    </Section>
  );
}

function FieldsSection({ t, worst }: { t: Translate; worst: boolean }) {
  const label = worst ? t("kit.long.label") : t("kit.sample.emailLabel");
  const value = worst
    ? "gulnazym.abdikadyrova-seifullina.2023@kazakh-national-university.edu.kz"
    : "";
  return (
    <Section title={t("kit.section.fields")}>
      <div className="grid gap-20 stack:grid-cols-2">
        <TextField
          label={label}
          hint={t("kit.sample.emailHint")}
          type="email"
          autoComplete="off"
          placeholder="name@university.kz"
          defaultValue={value}
        />
        <TextField
          label={label}
          required
          type="email"
          autoComplete="off"
          defaultValue={worst ? value : "aigerim@univer"}
          error={t("kit.sample.emailError")}
        />
        <TextField label={label} disabled defaultValue={worst ? value : "aigerim@university.kz"} />
        <TextField
          label={label}
          hint={t("kit.sample.emailHint")}
          required
          placeholder="name@university.kz"
        />
      </div>
    </Section>
  );
}

function ChoiceSection({ t, worst }: { t: Translate; worst: boolean }) {
  const label = worst ? t("kit.long.label") : t("kit.sample.groupLabel");
  const options = worst ? GROUPS_WORST : GROUPS;
  const checkLabel = worst ? t("kit.long.label") : t("kit.sample.notifyLabel");
  return (
    <Section title={t("kit.section.choice")}>
      <div className="grid gap-20 stack:grid-cols-3">
        <Select label={label} options={options} defaultValue={worst ? "long" : ""} />
        <Select
          label={label}
          options={options}
          required
          defaultValue=""
          error={t("kit.sample.groupError")}
        />
        <Select label={label} options={options} disabled defaultValue="is-23-1" />
      </div>
      <div className="grid gap-8 stack:grid-cols-2">
        <Checkbox label={checkLabel} hint={t("kit.sample.notifyHint")} />
        <Checkbox label={checkLabel} defaultChecked />
        <Checkbox label={checkLabel} disabled />
        <Checkbox label={checkLabel} disabled defaultChecked />
      </div>
    </Section>
  );
}

function PlatesSection({ t, worst }: { t: Translate; worst: boolean }) {
  const room = worst ? "А-1204Б" : "312";
  const caption = worst
    ? `${t("room.floor", { floor: 12 })}, Бас ғимарат`
    : t("room.floor", { floor: 3 });
  const statuses: { status: RoomStatus; until?: string }[] = worst
    ? [{ status: "free" }, { status: "soon" }, { status: "busy" }]
    : [
        { status: "free", until: "14:20" },
        { status: "soon", until: "13:05" },
        { status: "busy", until: "15:40" },
      ];
  return (
    <>
      <Section title={t("kit.section.plates")}>
        <Row>
          <Swatch label={t("kit.state.default")}>
            <RoomPlate number={room} caption={caption} />
          </Swatch>
          <Swatch label={t("kit.state.current")}>
            <RoomPlate number={room} caption={caption} current />
          </Swatch>
          <Swatch label={t("kit.state.default")}>
            <RoomPlate number={room} size="lg" />
          </Swatch>
          <Swatch label={t("kit.state.current")}>
            <RoomPlate number={room} size="lg" current />
          </Swatch>
        </Row>
      </Section>
      <Section title={t("kit.section.status")}>
        <Row>
          {statuses.map(({ status, until }) => (
            <StatusChip key={status} status={status} {...(until ? { until } : {})} />
          ))}
        </Row>
      </Section>
    </>
  );
}

function LessonsPanel({ t, worst }: { t: Translate; worst: boolean }) {
  const lessons = worst ? LESSONS_WORST : LESSONS;
  return (
    <Panel
      title={t("kit.sample.panelTitle")}
      action={
        <Button variant="quiet" className="-my-8">
          {t("kit.sample.panelAction")}
        </Button>
      }
    >
      <ul>
        {lessons.map((lesson) => (
          <li
            key={lesson.room}
            className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-16 gap-y-8 border-b border-line px-16 py-12 last:border-0 phone:grid-cols-[auto_minmax(0,1fr)_auto]"
          >
            <RoomPlate number={lesson.room} current={lesson.current ?? false} />
            <div className="min-w-0">
              <p className="font-semibold break-words">{lesson.teacher}</p>
              <p className="text-small text-sub break-words">{lesson.group}</p>
            </div>
            <div className="col-start-2 grid justify-items-start gap-4 phone:col-start-3 phone:justify-items-end">
              <span className="font-semibold tabular-nums">
                {lesson.start}-{lesson.end}
              </span>
              <StatusChip status={lesson.status} />
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

type TableState = "ready" | "loading" | "empty" | "error";

function TableSection({ t, worst }: { t: Translate; worst: boolean }) {
  const [state, setState] = useState<TableState>("ready");
  const rows = worst ? [...STUDENTS_WORST, ...STUDENTS] : STUDENTS;
  const columns: Column<StudentRow>[] = [
    { id: "name", header: t("kit.sample.student"), cell: (row) => row.name },
    { id: "group", header: t("kit.sample.group"), cell: (row) => row.group, secondary: true },
    { id: "score", header: t("kit.sample.score"), cell: (row) => row.score, numeric: true },
    {
      id: "attendance",
      header: t("kit.sample.attendance"),
      cell: (row) => (row.attendance === null ? null : `${row.attendance}%`),
      numeric: true,
    },
  ];
  const stateOptions = [
    { value: "ready", label: t("kit.state.default") },
    { value: "loading", label: t("kit.state.loading") },
    { value: "empty", label: t("kit.state.empty") },
    { value: "error", label: t("kit.state.error") },
  ];

  return (
    <section className="grid min-w-0 grid-cols-1 gap-12">
      <div className="flex flex-wrap items-end justify-between gap-12">
        <h2 className="text-section-title font-bold">{t("kit.section.table")}</h2>
        <Select
          className="w-full phone:w-auto"
          label={t("kit.tableState")}
          options={stateOptions}
          placeholder={false}
          value={state}
          onChange={(event) => setState(event.target.value as TableState)}
        />
      </div>
      <div className="rounded-lg border border-line bg-surface">
        <DataTable
          caption={t("kit.section.table")}
          columns={columns}
          rows={state === "empty" ? [] : rows}
          rowKey={(row) => row.id}
          loading={state === "loading"}
          error={
            state === "error"
              ? { text: t("kit.sample.errorText"), onRetry: () => setState("loading") }
              : null
          }
          empty={{
            title: t("kit.sample.emptyTitle"),
            text: t("kit.sample.emptyText"),
            action: <Button variant="secondary">{t("kit.sample.emptyAction")}</Button>,
          }}
        />
      </div>
    </section>
  );
}

function StatesSection({ t }: { t: Translate }) {
  return (
    <section className="grid min-w-0 grid-cols-1 gap-12">
      <h2 className="text-section-title font-bold">{t("kit.section.states")}</h2>
      <div className="grid gap-16 stack:grid-cols-3">
        <div className="rounded-lg border border-line bg-surface">
          <LoadingState />
        </div>
        <div className="rounded-lg border border-line bg-surface">
          <EmptyState
            title={t("kit.sample.emptyTitle")}
            text={t("kit.sample.emptyText")}
            action={<Button variant="secondary">{t("kit.sample.emptyAction")}</Button>}
          />
        </div>
        <div className="rounded-lg border border-line bg-surface">
          <ErrorState text={t("kit.sample.errorText")} onRetry={() => undefined} />
        </div>
      </div>
    </section>
  );
}

/* Type scale and motion (FE0). Token names stay in English: they are code. */

const TYPE_STEPS = [
  { token: "display", spec: "clamp(40, 6vw, 72) / 1.02 · 800", sample: "kit.type.display" },
  { token: "headline", spec: "clamp(28, 3.4vw, 44) / 1.08 · 700", sample: "kit.type.headline" },
  { token: "page-title", spec: "28 / 1.15 · 700", sample: "kit.type.title" },
  { token: "lead", spec: "18 / 1.5 · 400", sample: "kit.type.lead" },
  { token: "body", spec: "15 / 1.5 · 400", sample: "kit.type.body" },
  { token: "small", spec: "13 / 1.5 · 400", sample: "kit.type.small" },
] as const;

const TYPE_CLASS: Record<(typeof TYPE_STEPS)[number]["token"], string> = {
  display: "text-display",
  headline: "text-headline",
  "page-title": "text-page-title font-bold",
  lead: "text-lead text-sub",
  body: "text-body",
  small: "text-small text-sub",
};

function TypeSection({ t, worst }: { t: Translate; worst: boolean }) {
  return (
    <Section title={t("kit.section.type")}>
      <div className="grid gap-24">
        {TYPE_STEPS.map(({ token, spec, sample }) => (
          <div key={token} className="grid min-w-0 gap-6 border-b border-line pb-20 last:border-0">
            <span className="text-small text-sub tabular-nums">
              <code className="font-semibold text-ink">text-{token}</code> · {spec}
            </span>
            <p className={cx("max-w-measure min-w-0 break-words", TYPE_CLASS[token])}>
              {worst ? t("kit.long.label") : t(sample)}
            </p>
          </div>
        ))}
        <div className="grid gap-6">
          <span className="text-small text-sub tabular-nums">
            <code className="font-semibold text-ink">text-plate-xl</code> · 64 / 1 · 800
          </span>
          <span className="inline-flex w-fit rounded-sm bg-plate px-16 py-12 text-plate-xl text-on-plate tabular-nums">
            {worst ? "А-1204Б" : "312"}
          </span>
        </div>
      </div>
    </Section>
  );
}

const CASCADE = [
  "08:00 · 312",
  "09:50 · 118",
  "11:40 · 405",
  "13:30 · 210",
  "15:20 · 312",
  "17:10 · 007",
];
const ROOMS = ["312", "118", "405"];

/** A press, an entry and exit, a cascade, a view change, a route and a scroll reveal. */
function MotionSection({ t }: { t: Translate }) {
  const reduced = useReducedMotion();
  const [hintOpen, setHintOpen] = useState(false);
  const hintRef = useRef<HTMLDivElement>(null);
  const exitRef = useRef<Animation | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const routeRef = useRef<SVGPathElement>(null);
  const [room, setRoom] = useState(0);
  const plateName = `kit-plate-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;

  // Entry: runs once per opening, not on every re-render.
  useLayoutEffect(() => {
    if (hintOpen && hintRef.current)
      animate(hintRef.current, [
        { opacity: 0, transform: "translateY(-4px) scale(0.98)" },
        { opacity: 1, transform: "none" },
      ]);
  }, [hintOpen]);

  const toggleHint = () => {
    const running = exitRef.current;
    if (running) {
      // Clicked again while leaving: turn back from where it is.
      exitRef.current = null;
      running.onfinish = () => running.cancel();
      running.reverse();
      return;
    }
    const element = hintRef.current;
    if (!hintOpen || !element) {
      setHintOpen(true);
      return;
    }
    const exit = animate(
      element,
      [
        { opacity: 1, transform: "none" },
        { opacity: 0, transform: "translateY(-4px)" },
      ],
      { duration: "exit", fill: "forwards" },
    );
    if (!exit) {
      setHintOpen(false);
      return;
    }
    exitRef.current = exit;
    exit.onfinish = () => {
      exitRef.current = null;
      setHintOpen(false);
    };
  };

  const playCascade = () => {
    const items = listRef.current?.children ?? [];
    Array.from(items).forEach((item, index) =>
      animate(
        item,
        [
          { opacity: 0, transform: "translateY(8px)" },
          { opacity: 1, transform: "none" },
        ],
        { delay: staggerDelay(index) },
      ),
    );
  };

  const playRoute = () => {
    if (routeRef.current)
      animate(routeRef.current, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], {
        duration: "draw",
        easing: "inOut",
      });
  };

  const nextRoom = () =>
    void withViewTransition(() => flushSync(() => setRoom((value) => (value + 1) % ROOMS.length)));

  return (
    <Section title={t("kit.section.motion")}>
      <p className="max-w-measure text-small text-sub" role="status">
        {reduced ? t("kit.motion.reducedOn") : t("kit.motion.reducedOff")}
      </p>
      <div className="grid gap-24 stack:grid-cols-2">
        <Swatch label={`${t("kit.motion.press")} · press 120 ms`}>
          <Button>{t("kit.sample.saveGrades")}</Button>
        </Swatch>

        <Swatch label={`${t("kit.motion.enter")} · enter 240 / exit 160 ms`}>
          <Button variant="secondary" aria-expanded={hintOpen} onClick={toggleHint}>
            {hintOpen ? t("kit.motion.hide") : t("kit.motion.show")}
          </Button>
          {hintOpen ? (
            <div
              ref={hintRef}
              className="origin-top rounded-md bg-signal-tint px-12 py-8 text-small text-ink"
            >
              {t("kit.motion.hint")}
            </div>
          ) : null}
        </Swatch>

        <Swatch label={`${t("kit.motion.stagger")} · 40 ms × 6`}>
          <Button variant="secondary" onClick={playCascade}>
            {t("kit.motion.replayCascade")}
          </Button>
          <ol ref={listRef} className="grid gap-4 text-small tabular-nums">
            {CASCADE.map((line) => (
              <li key={line} className="rounded-sm bg-muted px-8 py-4">
                {line}
              </li>
            ))}
          </ol>
        </Swatch>

        <Swatch label={`${t("kit.motion.view")} · route 200 ms`}>
          <Button variant="secondary" onClick={nextRoom}>
            {t("kit.motion.nextRoom")}
          </Button>
          <span style={{ viewTransitionName: plateName }}>
            <RoomPlate number={ROOMS[room] ?? "312"} size="lg" />
          </span>
        </Swatch>

        <Swatch label={`${t("kit.motion.draw")} · draw 1200 ms`}>
          <Button variant="secondary" onClick={playRoute}>
            {t("kit.motion.replayRoute")}
          </Button>
          <svg viewBox="0 0 240 120" className="w-full max-w-[320px]" aria-hidden="true">
            <rect
              x="1"
              y="1"
              width="238"
              height="118"
              rx="6"
              className="fill-plan-corridor stroke-plan-wall"
            />
            <rect x="16" y="16" width="64" height="40" className="fill-surface stroke-plan-wall" />
            <rect x="160" y="64" width="64" height="40" className="fill-surface stroke-plan-wall" />
            <path
              ref={routeRef}
              d="M48 56 V84 H140 V84 H160"
              pathLength={1}
              strokeDasharray="1"
              strokeDashoffset="0"
              className="fill-none stroke-signal"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="192" cy="84" r="5" className="fill-signal" />
          </svg>
        </Swatch>

        <Swatch label={`${t("kit.motion.reveal")} · 12 px, 240 ms`}>
          <div className="grid w-full gap-8">
            {[0, 1, 2].map((index) => (
              <Reveal
                key={index}
                index={index}
                className="rounded-sm bg-muted px-12 py-8 text-small"
              >
                {t("kit.type.body")}
              </Reveal>
            ))}
          </div>
        </Swatch>
      </div>
    </Section>
  );
}

function KitSections({ t, worst }: { t: Translate; worst: boolean }) {
  return (
    <div className="grid grid-cols-1 gap-32">
      <TypeSection t={t} worst={worst} />
      <MotionSection t={t} />
      <ButtonsSection t={t} worst={worst} />
      <FieldsSection t={t} worst={worst} />
      <ChoiceSection t={t} worst={worst} />
      <PlatesSection t={t} worst={worst} />
      <LessonsPanel t={t} worst={worst} />
      <TableSection t={t} worst={worst} />
      <StatesSection t={t} />
    </div>
  );
}

function Controls({
  worst,
  setWorst,
  compare,
  setCompare,
}: {
  worst: boolean;
  setWorst: (value: boolean) => void;
  compare: boolean;
  setCompare: (value: boolean) => void;
}) {
  const { locale, setLocale, t } = useLocale();
  const { theme, setTheme } = useTheme();
  return (
    <Panel title={t("kit.controls")} padded>
      <div className="grid gap-16 stack:grid-cols-2">
        <Select
          label={t("language.label")}
          placeholder={false}
          options={LOCALES.map((code) => ({ value: code, label: LOCALE_NAME[code] }))}
          value={locale}
          onChange={(event) => setLocale(event.target.value as Locale)}
        />
        <Select
          label={t("theme.label")}
          placeholder={false}
          options={THEME_PREFERENCES.map((value) => ({
            value,
            label: t(`theme.${value}` as const),
          }))}
          value={theme}
          onChange={(event) => setTheme(event.target.value as ThemePreference)}
        />
        <Checkbox
          label={t("kit.worstCase")}
          checked={worst}
          onChange={(event) => setWorst(event.target.checked)}
        />
        <Checkbox
          label={t("kit.compare")}
          checked={compare}
          onChange={(event) => setCompare(event.target.checked)}
        />
      </div>
    </Panel>
  );
}

function Kit() {
  const { t } = useLocale();
  const [worst, setWorst] = useState(false);
  const [compare, setCompare] = useState(false);

  return (
    <div className="max-w-content">
      <PageHeader title={t("kit.title")} lede={t("kit.lede")} />
      <div className="grid grid-cols-1 gap-32">
        <Controls worst={worst} setWorst={setWorst} compare={compare} setCompare={setCompare} />
        {compare ? (
          <div className="grid gap-16 stack:grid-cols-2">
            {(["light", "dark"] as const).map((theme) => (
              <div
                key={theme}
                data-theme={theme}
                className={cx(
                  "min-w-0 rounded-lg bg-paper p-16 text-ink inset-ring inset-ring-line",
                )}
              >
                <p className="mb-16 font-semibold">{t(`theme.${theme}` as const)}</p>
                <KitSections key={String(worst)} t={t} worst={worst} />
              </div>
            ))}
          </div>
        ) : (
          // Remount on toggle so uncontrolled fields pick up the new sample values.
          <KitSections key={String(worst)} t={t} worst={worst} />
        )}
      </div>
    </div>
  );
}
