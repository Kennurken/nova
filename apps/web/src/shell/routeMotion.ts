/**
 * Screen changes inside the cabinet (docs/plans/FRONTEND.md, FE2): the router wraps
 * a navigation in a View Transition of type `route`; styles.css then keeps the
 * sidebar still and moves only the page (opacity and 8 px, 200 ms).
 *
 * Only browsers with View Transition types get it. Elsewhere, under reduced motion
 * and on the way to or from the public site and sign-in, the swap is instant.
 */
import { prefersReducedMotion } from "../lib/motion";

/** Addresses outside the cabinet shell. */
const OUTSIDE_CABINET = ["/welcome", "/sign-in"] as const;

export function isCabinetPath(pathname: string): boolean {
  return !OUTSIDE_CABINET.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

/** True when the browser can run a typed View Transition (Chrome 125+, Safari 18.2+). */
export function supportsRouteTransitions(): boolean {
  if (typeof document === "undefined" || typeof CSS === "undefined") return false;
  const doc = document as Document & { startViewTransition?: unknown };
  return (
    typeof doc.startViewTransition === "function" &&
    typeof CSS.supports === "function" &&
    CSS.supports("selector(:active-view-transition-type(route))")
  );
}

export interface RouteChange {
  fromLocation?: { pathname: string };
  toLocation: { pathname: string };
  pathChanged: boolean;
}

/** The router's `types` callback: `["route"]` for a move between two cabinet screens, else no transition. */
export function routeTransitionTypes({
  fromLocation,
  toLocation,
  pathChanged,
}: RouteChange): string[] | false {
  if (!fromLocation || !pathChanged || prefersReducedMotion()) return false;
  return isCabinetPath(fromLocation.pathname) && isCabinetPath(toLocation.pathname)
    ? ["route"]
    : false;
}
