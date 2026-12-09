import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../test/render";
import { RootError, RouteError } from "./RouteError";

function renderThrowing(error: Error) {
  const rootRoute = createRootRoute({ errorComponent: RootError });
  const broken = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => {
      throw error;
    },
    errorComponent: RouteError,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([broken]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  return renderWithProviders(<RouterProvider router={router} />);
}

describe("RouteError", () => {
  it("says a new version is out when a chunk of the old build is gone", async () => {
    renderThrowing(new TypeError("Importing a module script failed."));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Вышла новая версия Nova" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Обновить страницу" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "На главную" })).toBeTruthy();
  });

  it("gives the plain line for any other failure", async () => {
    renderThrowing(new Error("boom"));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Не удалось открыть экран" }),
    ).toBeTruthy();
    expect(screen.queryByText(/boom/)).toBeNull();
  });
});
