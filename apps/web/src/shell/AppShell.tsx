import { Link, Outlet, useRouter, useRouterState } from "@tanstack/react-router";
import { useEffect, useId, useRef } from "react";
import { cx } from "../lib/cx";
import { useLocale } from "../lib/i18n";
import { isStudent } from "../lib/roles";
import { useOwnSkin } from "../lib/skin";
import { useAuth } from "../lib/useAuth";
import {
  AccountCard,
  DemoPilotLink,
  RailLanguageSwitch,
  SettingsMenu,
  SignOutButton,
  ThemeSelect,
} from "./Account";
import { Toaster } from "../ui/Toast";
import { NavList, railFocus } from "./Nav";

/** Below this width the sidebar folds into a top bar and a drawer (`stack` in the tokens). */
const STACK_QUERY = "(min-width: 900px)";

function Brand({
  className,
  onNavigate,
}: {
  className?: string;
  onNavigate?: (() => void) | undefined;
}) {
  const { t } = useLocale();
  return (
    <Link
      to="/"
      onClick={onNavigate}
      className={cx("flex items-center gap-10 rounded-sm", railFocus, className)}
    >
      <span
        aria-hidden="true"
        className="grid size-24 place-items-center rounded-sm bg-signal text-body font-extrabold text-on-signal"
      >
        N
      </span>
      <span translate="no" className="text-brand font-extrabold">
        {t("app.name")}
      </span>
    </Link>
  );
}

const railButton = cx(
  "inline-flex min-h-control touch:min-h-tap items-center rounded-sm px-10 text-small font-medium",
  "text-on-rail transition-colors duration-state hover:bg-rail-hover",
  railFocus,
);

/**
 * After a move to another screen, focus goes to the new page's heading, so a
 * screen reader announces where the person is and Tab starts from the content.
 * The first load keeps the browser's own focus.
 */
function useFocusPageOnNavigate() {
  const router = useRouter();
  useEffect(
    () =>
      router.subscribe("onResolved", (event) => {
        if (!event.fromLocation || !event.pathChanged) return;
        requestAnimationFrame(() => {
          const main = document.getElementById("main");
          const target = main?.querySelector<HTMLElement>("h1") ?? main;
          if (!target) return;
          if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
          target.focus({ preventScroll: true });
        });
      }),
    [router],
  );
}

/**
 * A thin signal line over the content while a screen loads (A19). It shows only
 * when loading takes longer than 150 ms (a CSS delay), creeps to 85 % and, once
 * the screen is there, fills and fades. Styles in styles.css (`.nova-route-progress`).
 */
function RouteProgress({ pending }: { pending: boolean }) {
  return (
    <div
      aria-hidden="true"
      className="sticky top-[calc(56px+var(--safe-top))] z-10 h-0 stack:top-safe"
    >
      <div className="nova-route-progress" data-pending={pending ? "" : undefined} />
    </div>
  );
}

/**
 * Below 900 px: the navigation in a modal `<dialog>` sliding in from the left
 * (240 ms in, 160 ms out, styles.css `.nova-drawer`). The dialog brings the
 * focus trap and Esc; closing hands focus back to the Menu button.
 */
function useDrawer() {
  const drawer = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);

  const open = () => {
    const dialog = drawer.current;
    if (!dialog) return;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('nav [aria-current="page"]')?.focus();
  };
  const close = () => drawer.current?.close();

  // Growing past 900 px with the drawer open would leave a modal over the sidebar.
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const wide = window.matchMedia(STACK_QUERY);
    const onChange = () => {
      if (wide.matches) drawer.current?.close();
    };
    wide.addEventListener("change", onChange);
    return () => wide.removeEventListener("change", onChange);
  }, []);

  return { drawer, opener, open, close };
}

/**
 * The cabinet shell of direction A. From 900 px: a dark 232 px sidebar (brand,
 * screens, then the person, settings and sign-out). Below: a 56 px top bar and the
 * same content in a drawer. Screen changes move only the page (`.nova-page`).
 */
export function AppShell() {
  const { t } = useLocale();
  const drawerId = useId();
  const { drawer, opener, open, close } = useDrawer();
  const pending = useRouterState({ select: (state) => state.status === "pending" });
  useFocusPageOnNavigate();
  const { me } = useAuth();
  useOwnSkin(isStudent(me?.role) ? me?.id : undefined);

  return (
    <div className="min-h-page stack:grid stack:grid-cols-[var(--spacing-sidebar)_minmax(0,1fr)]">
      <a
        href="#main"
        className="sr-only z-30 rounded-md bg-signal px-16 py-8 font-semibold whitespace-nowrap text-on-signal focus:not-sr-only focus:fixed focus:top-8 focus:left-8"
      >
        {t("nav.skip")}
      </a>

      <header className="sticky top-safe z-20 flex h-[56px] items-center justify-between gap-12 bg-rail px-12 text-on-rail stack:hidden">
        <Brand className="px-4" />
        <button
          ref={opener}
          type="button"
          aria-haspopup="dialog"
          aria-controls={drawerId}
          onClick={open}
          className={railButton}
        >
          {t("nav.menu")}
        </button>
      </header>

      <header className="hidden bg-rail text-on-rail stack:sticky stack:top-safe stack:flex stack:h-page stack:flex-col stack:gap-4 stack:overflow-y-auto stack:px-12 stack:py-20">
        <Brand className="px-10 pb-20" />
        <NavList variant="sidebar" />
        <div className="mt-auto grid gap-10 border-t border-rail-line pt-12">
          <AccountCard />
          <div className="flex flex-wrap gap-4">
            <SettingsMenu />
            <SignOutButton />
          </div>
        </div>
      </header>

      <main
        id="main"
        tabIndex={-1}
        aria-busy={pending || undefined}
        className="min-w-0 focus:outline-none"
      >
        <RouteProgress pending={pending} />
        <div className="px-content-x-compact py-content-y-compact stack:px-content-x stack:py-content-y">
          <div className="nova-page">
            <Outlet />
          </div>
        </div>
      </main>

      <Toaster />

      <dialog
        ref={drawer}
        id={drawerId}
        aria-label={t("nav.menu")}
        onClose={() => opener.current?.focus()}
        // A click on the backdrop lands on the dialog itself: close, as Esc does.
        onClick={(event) => event.target === event.currentTarget && close()}
        className="nova-drawer fixed inset-y-0 overscroll-contain left-0 m-0 h-dvh max-h-none w-[min(300px,86vw)] max-w-none bg-rail p-0 text-on-rail stack:hidden"
      >
        <div className="flex min-h-full flex-col gap-12 px-12 pt-[calc(8px+var(--safe-top))] pb-[calc(20px+var(--safe-bottom))]">
          <div className="flex h-[48px] items-center justify-between gap-12">
            <Brand className="px-4" onNavigate={close} />
            <button type="button" onClick={close} className={railButton}>
              {t("nav.close")}
            </button>
          </div>
          <NavList variant="drawer" onNavigate={close} />
          <div className="mt-auto grid gap-12 border-t border-rail-line pt-12">
            <AccountCard onNavigate={close} />
            <RailLanguageSwitch />
            <ThemeSelect />
            <DemoPilotLink onNavigate={close} />
            <SignOutButton className="justify-self-start" />
          </div>
        </div>
      </dialog>
    </div>
  );
}
