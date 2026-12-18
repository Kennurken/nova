import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  redirect,
} from "@tanstack/react-router";
import { ensureReady, getSnapshot } from "./lib/authStore";
import { withReload } from "./lib/chunkReload";
import { validateJournalSearch } from "./routes/grades/links";
import { Home } from "./routes/home/Home";
import { NotFound } from "./routes/NotFound";
import { RootError, RouteError } from "./routes/RouteError";
import { isStudent } from "./lib/roles";
import { validateRatingSearch } from "./routes/rating/links";
import { validateScheduleSearch } from "./routes/schedule/links";
import { SignIn } from "./routes/sign-in/SignIn";
import { validateStudentsSearch } from "./routes/students/links";
import { AppShell } from "./shell/AppShell";
import { routeTransitionTypes, supportsRouteTransitions } from "./shell/routeMotion";
import {
  EditorSkeleton,
  PendingPage,
  PlanSkeleton,
  ProfileSkeleton,
  RatingSkeleton,
  RosterSkeleton,
  ShopSkeleton,
  TableSkeleton,
  WeekSkeleton,
} from "./ui/PageSkeletons";
import { LoadingState } from "./ui/States";

const rootRoute = createRootRoute({
  component: Outlet,
  notFoundComponent: NotFound,
  errorComponent: RootError,
});

const signInRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/sign-in",
  component: SignIn,
  pendingComponent: () => <LoadingState />,
  beforeLoad: async () => {
    await ensureReady();
    if (getSnapshot().status === "signed-in") throw redirect({ to: "/" });
  },
});

/** The public one-page site (DEMO-W1): what Nova is and the pilot request form. */
const landingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/welcome",
  pendingComponent: () => <LoadingState />,
}).lazy(withReload(() => import("./routes/landing/landing.lazy").then((module) => module.Route)));

/** Pathless layout: every cabinet route lives here, guarded behind a signed-in session. */
const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "app",
  component: AppShell,
  pendingComponent: () => <LoadingState />,
  beforeLoad: async ({ location }) => {
    await ensureReady();
    if (getSnapshot().status === "signed-in") return;
    // A visitor at the root meets the site; any other cabinet address asks to sign in.
    throw redirect({ to: location.pathname === "/" ? "/welcome" : "/sign-in" });
  },
});

const homeRoute = createRoute({ getParentRoute: () => appRoute, path: "/", component: Home });

/** Internal showcase of the design system. Loaded on demand, outside the main bundle. */
const kitRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/_kit",
  pendingComponent: () => <LoadingState />,
}).lazy(withReload(() => import("./routes/kit.lazy").then((module) => module.Route)));

const gradesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/grades",
  validateSearch: validateJournalSearch,
  pendingComponent: () => (
    <PendingPage titleKey="grades.title">
      <TableSkeleton />
    </PendingPage>
  ),
}).lazy(withReload(() => import("./routes/grades/grades.lazy").then((module) => module.Route)));

const studentsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/students",
  validateSearch: validateStudentsSearch,
  pendingComponent: () => (
    <PendingPage titleKey={isStudent(getSnapshot().me?.role) ? "nav.classmates" : "students.title"}>
      <RosterSkeleton />
    </PendingPage>
  ),
}).lazy(withReload(() => import("./routes/students/students.lazy").then((module) => module.Route)));

/** A student's profile (DF5): one's own with editing, or somebody's from my groups. */
const profileRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/students/$studentId",
  pendingComponent: () => <ProfileSkeleton />,
}).lazy(withReload(() => import("./routes/profile/profile.lazy").then((module) => module.Route)));

/** The rating of a group (DF6): the podium and the rest, a student sees their own place. */
const ratingRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/rating",
  validateSearch: validateRatingSearch,
  pendingComponent: () => (
    <PendingPage titleKey="rating.title">
      <RatingSkeleton />
    </PendingPage>
  ),
}).lazy(withReload(() => import("./routes/rating/rating.lazy").then((module) => module.Route)));

const scheduleRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/schedule",
  validateSearch: validateScheduleSearch,
  pendingComponent: () => (
    <PendingPage titleKey="schedule.title">
      <WeekSkeleton />
    </PendingPage>
  ),
}).lazy(withReload(() => import("./routes/schedule/schedule.lazy").then((module) => module.Route)));

/** The cosmetics shop (DF7): students and group leaders only, everyone else back home. */
const shopRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/shop",
  pendingComponent: () => (
    <PendingPage titleKey="shop.title">
      <ShopSkeleton />
    </PendingPage>
  ),
  beforeLoad: () => {
    const { me } = getSnapshot();
    if (!(me?.kind === "user" && isStudent(me.role))) throw redirect({ to: "/" });
  },
}).lazy(withReload(() => import("./routes/shop/shop.lazy").then((module) => module.Route)));

const mapRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/map",
  validateSearch: (search: Record<string, unknown>): { room?: string } =>
    typeof search["room"] === "string" ? { room: search["room"] } : {},
  pendingComponent: () => (
    <PendingPage titleKey="map.title">
      <PlanSkeleton />
    </PendingPage>
  ),
}).lazy(withReload(() => import("./routes/map/map.lazy").then((module) => module.Route)));

/** The map editor (U5): the university admin only; anyone else lands on the map. */
const mapEditRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/map/edit",
  pendingComponent: () => (
    <PendingPage titleKey="editor.title">
      <EditorSkeleton />
    </PendingPage>
  ),
  beforeLoad: () => {
    const { me } = getSnapshot();
    if (!(me?.kind === "user" && me.role === "university_admin")) throw redirect({ to: "/map" });
  },
}).lazy(withReload(() => import("./routes/map-editor/editor.lazy").then((module) => module.Route)));

const routeTree = rootRoute.addChildren([
  signInRoute,
  landingRoute,
  appRoute.addChildren([
    homeRoute,
    gradesRoute,
    studentsRoute,
    profileRoute,
    ratingRoute,
    scheduleRoute,
    shopRoute,
    mapRoute,
    mapEditRoute,
    kitRoute,
  ]),
]);

export const createAppRouter = () =>
  createRouter({
    routeTree,
    defaultPreload: "intent",
    // A screen that throws keeps the shell and says so in the user's language.
    defaultErrorComponent: RouteError,
    // Cabinet screens change through a typed View Transition (shell/routeMotion.ts).
    defaultViewTransition: supportsRouteTransitions() ? { types: routeTransitionTypes } : false,
  });

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
