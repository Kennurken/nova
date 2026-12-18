import { Link } from "@tanstack/react-router";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { cx } from "../lib/cx";
import { useT } from "../lib/i18n";
import { isStudent } from "../lib/roles";
import { useAuth } from "../lib/useAuth";
import { supportsRouteTransitions } from "./routeMotion";

/** The product's screens. `/_kit` (components) stays reachable by address, not from here (A17). */
const NAV_ITEMS = [
  { to: "/", key: "home", studentOnly: false },
  { to: "/grades", key: "grades", studentOnly: false },
  { to: "/students", key: "students", studentOnly: false },
  { to: "/rating", key: "rating", studentOnly: false },
  { to: "/schedule", key: "schedule", studentOnly: false },
  // The shop (DF7) is a student's and a group leader's own, same right as `shop:use`.
  { to: "/shop", key: "shop", studentOnly: true },
  { to: "/map", key: "map", studentOnly: false },
] as const;

export const railFocus = "focus-visible:outline-on-rail";

function NavLink({
  to,
  children,
  marker,
  onNavigate,
}: {
  to: (typeof NAV_ITEMS)[number]["to"];
  children: ReactNode;
  /** Draw the active bar on the link itself (the drawer); the sidebar has one bar that travels. */
  marker: boolean;
  onNavigate?: (() => void) | undefined;
}) {
  return (
    <Link
      to={to}
      activeOptions={{ exact: true, includeSearch: false }}
      onClick={onNavigate}
      className={cx(
        "relative flex min-h-control touch:min-h-tap items-center rounded-sm px-10",
        "text-on-rail transition-colors duration-state hover:bg-rail-hover",
        "aria-[current=page]:bg-rail-raised aria-[current=page]:font-semibold",
        marker &&
          "before:absolute before:inset-y-8 before:left-0 before:w-4 before:rounded-full before:bg-signal before:opacity-0 aria-[current=page]:before:opacity-100",
        railFocus,
      )}
    >
      {children}
    </Link>
  );
}

export function NavList({
  variant,
  onNavigate,
}: {
  variant: "sidebar" | "drawer";
  onNavigate?: (() => void) | undefined;
}) {
  const t = useT();
  const { me } = useAuth();
  const list = useRef<HTMLUListElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  /*
   * The one active bar of the sidebar. It rides to the current item on `transform`;
   * a MutationObserver on `aria-current` moves it in the same frame the link changes,
   * a ResizeObserver follows a language switch. Where the router runs View Transitions,
   * the bar jumps in the DOM and the transition's own group (`nova-nav-current` in
   * styles.css) carries it, so the two never fight. The first placement never animates.
   */
  useLayoutEffect(() => {
    const ul = list.current;
    const marker = bar.current;
    if (!ul || !marker) return;

    const place = () => {
      const current = ul.querySelector<HTMLElement>('[aria-current="page"]');
      if (!current) {
        marker.dataset.hidden = "";
        return;
      }
      delete marker.dataset.hidden;
      marker.style.height = `${current.offsetHeight - 16}px`;
      marker.style.transform = `translateY(${current.offsetTop + 8}px)`;
    };
    place();

    const ready = requestAnimationFrame(() => {
      if (!supportsRouteTransitions()) marker.dataset.glide = "";
    });
    const mutations = new MutationObserver(place);
    mutations.observe(ul, { subtree: true, attributeFilter: ["aria-current"] });
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    resize?.observe(ul);
    return () => {
      cancelAnimationFrame(ready);
      mutations.disconnect();
      resize?.disconnect();
    };
  }, []);

  const sidebar = variant === "sidebar";
  // The shop is a student's and a group leader's own: everyone else never sees the entry.
  const items = NAV_ITEMS.filter((item) => !item.studentOnly || isStudent(me?.role));

  return (
    <nav aria-label={t("nav.label")}>
      <ul ref={list} className="relative grid gap-4">
        {items.map((item) => (
          <li key={item.to}>
            <NavLink to={item.to} marker={!sidebar} onNavigate={onNavigate}>
              {/* A student's only group is their own: the same screen, named for them. */}
              {t(
                item.key === "students" && isStudent(me?.role)
                  ? "nav.classmates"
                  : `nav.${item.key}`,
              )}
            </NavLink>
          </li>
        ))}
        {sidebar ? (
          <span
            ref={bar}
            aria-hidden="true"
            className={cx(
              "nova-nav-current pointer-events-none absolute top-0 left-0 w-4 rounded-full bg-signal",
              "data-hidden:opacity-0 data-glide:transition-transform data-glide:duration-enter data-glide:ease-in-out",
            )}
          />
        ) : null}
      </ul>
    </nav>
  );
}
