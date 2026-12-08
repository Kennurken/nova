import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../test/render";
import { NotFound } from "./NotFound";

function renderAt(entries: string[]) {
  const rootRoute = createRootRoute({ notFoundComponent: NotFound });
  const home = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => <h1>Главная страница</h1>,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([home]),
    history: createMemoryHistory({ initialEntries: entries, initialIndex: entries.length - 1 }),
  });
  return renderWithProviders(<RouterProvider router={router} />);
}

describe("NotFound", () => {
  it("shows the 404 plate, says what happened and links home", async () => {
    const user = userEvent.setup();
    renderAt(["/nowhere"]);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Такой страницы нет" }),
    ).toBeTruthy();
    expect(screen.getByRole("img", { name: "Ошибка 404" }).textContent).toBe("404");
    // Opened straight from an address: there is nowhere to go back to.
    expect(screen.queryByRole("button", { name: "Назад" })).toBeNull();
    await user.click(screen.getByRole("link", { name: "На главную" }));
    expect(await screen.findByRole("heading", { name: "Главная страница" })).toBeTruthy();
  });

  it("goes back to the page the visitor came from", async () => {
    const user = userEvent.setup();
    renderAt(["/", "/nowhere"]);
    await screen.findByRole("heading", { name: "Такой страницы нет" });
    await user.click(screen.getByRole("button", { name: "Назад" }));
    expect(await screen.findByRole("heading", { name: "Главная страница" })).toBeTruthy();
  });
});
