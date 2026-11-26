import { createRootRoute, createRoute, createRouter } from "@tanstack/react-router";
import { Home } from "./routes/Home";
import { NotFound } from "./routes/NotFound";
import { AppShell } from "./shell/AppShell";
import { LoadingState } from "./ui/States";

const rootRoute = createRootRoute({ component: AppShell, notFoundComponent: NotFound });

const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: Home });

/** Internal showcase of the design system. Loaded on demand, outside the main bundle. */
const kitRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/_kit",
  pendingComponent: () => <LoadingState />,
}).lazy(() => import("./routes/kit.lazy").then((module) => module.Route));

const routeTree = rootRoute.addChildren([homeRoute, kitRoute]);

export const createAppRouter = () => createRouter({ routeTree, defaultPreload: "intent" });

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
