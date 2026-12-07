import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { animate } from "../../lib/motion";
import { CheckIcon } from "../../ui/icons";

type Status = "now" | "later";

interface Role {
  key: "student" | "teacher" | "curator" | "admin";
  items: readonly (readonly [string, Status])[];
}

const STUDENT: Role = {
  key: "student",
  items: [
    ["schedule", "now"],
    ["grades", "now"],
    ["map", "now"],
    ["app", "later"],
  ],
};

export const ROLES: readonly Role[] = [
  STUDENT,
  {
    key: "teacher",
    items: [
      ["journal", "now"],
      ["reason", "now"],
      ["export", "later"],
    ],
  },
  {
    key: "curator",
    items: [
      ["search", "now"],
      ["groups", "now"],
      ["broadcast", "later"],
    ],
  },
  {
    key: "admin",
    items: [
      ["import", "now"],
      ["totp", "now"],
      ["isolation", "now"],
    ],
  },
];

/**
 * "Who gets what" (A05): one list behind role tabs instead of four cards. ARIA tabs
 * with a roving tab stop: arrows, Home and End move between roles.
 */
export function RoleTabs() {
  const { t } = useLocale();
  // The keys are typed per role; one cast keeps the table above readable.
  const tt = t as (key: string) => string;
  const [active, setActive] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const indicator = useRef<HTMLSpanElement>(null);
  const tablist = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const shown = useRef(active);

  // The underline rides to the chosen tab on transform only; it follows wraps and
  // language changes through the ResizeObserver. The first placement does not animate.
  useLayoutEffect(() => {
    const place = () => {
      const tab = tabs.current[active];
      const bar = indicator.current;
      if (!tab || !bar) return;
      bar.style.transform = `translate(${tab.offsetLeft}px, ${tab.offsetTop + tab.offsetHeight - 2}px) scaleX(${tab.offsetWidth})`;
    };
    place();
    // Transitions switch on only after the first position has been painted.
    const ready = requestAnimationFrame(() => {
      if (indicator.current) indicator.current.dataset.ready = "";
    });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    if (tablist.current) observer?.observe(tablist.current);
    return () => {
      cancelAnimationFrame(ready);
      observer?.disconnect();
    };
  }, [active]);

  // The new role's list fades in over 160 ms; the old one is already gone, so they never overlap.
  useEffect(() => {
    if (shown.current === active || !list.current) return;
    shown.current = active;
    const fade = animate(list.current, [{ opacity: 0 }, { opacity: 1 }], { duration: "exit" });
    return () => fade?.cancel();
  }, [active]);
  const role = ROLES[active] ?? STUDENT;

  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    const last = ROLES.length - 1;
    const next =
      event.key === "ArrowRight"
        ? active === last
          ? 0
          : active + 1
        : event.key === "ArrowLeft"
          ? active === 0
            ? last
            : active - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    setActive(next);
    tabs.current[next]?.focus();
  }

  return (
    <div className="grid max-w-[48rem] gap-24">
      <div
        ref={tablist}
        role="tablist"
        aria-label={t("landing.roles.tabs")}
        onKeyDown={onKey}
        className="relative flex flex-wrap gap-x-4 shadow-[inset_0_-1px_0_var(--color-line)]"
      >
        {ROLES.map((item, index) => {
          const selected = index === active;
          return (
            <button
              key={item.key}
              ref={(node) => {
                tabs.current[index] = node;
              }}
              type="button"
              role="tab"
              id={`role-tab-${item.key}`}
              aria-selected={selected}
              aria-controls="role-panel"
              tabIndex={selected ? 0 : -1}
              onClick={() => setActive(index)}
              className={cx(
                "-mb-px min-h-tap shrink-0 rounded-t-sm border-b-2 px-12 font-semibold whitespace-nowrap transition-colors duration-state",
                selected ? "border-signal text-ink" : "border-transparent text-sub hover:text-ink",
              )}
            >
              {tt(`landing.roles.${item.key}.title`)}
            </button>
          );
        })}
        <span
          ref={indicator}
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 h-[2px] w-[1px] origin-left bg-signal data-ready:transition-transform data-ready:duration-enter data-ready:ease-out"
        />
      </div>
      <div
        role="tabpanel"
        id="role-panel"
        aria-labelledby={`role-tab-${role.key}`}
        tabIndex={0}
        className="rounded-sm"
      >
        <ul ref={list} className="divide-y divide-line">
          {role.items.map(([item, status]) => (
            <li key={item} className="flex items-baseline justify-between gap-16 py-16">
              <span className="text-lead">{tt(`landing.roles.${role.key}.items.${item}`)}</span>
              <span
                className={cx(
                  "inline-flex shrink-0 items-center gap-6 text-small font-semibold",
                  status === "now" ? "text-free-text" : "text-sub",
                )}
              >
                {status === "now" ? <CheckIcon /> : null}
                {t(`landing.roles.status.${status}`)}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
