import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../../test/render";
import { ROUTE_PATH } from "./Hero";
import { Landing } from "./Landing";

/** The page uses router links, so it renders inside a tiny in-memory router. */
async function renderLanding() {
  const root = createRootRoute();
  const welcome = createRoute({ getParentRoute: () => root, path: "/welcome", component: Landing });
  const signIn = createRoute({ getParentRoute: () => root, path: "/sign-in" });
  const router = createRouter({
    routeTree: root.addChildren([welcome, signIn]),
    history: createMemoryHistory({ initialEntries: ["/welcome"] }),
  });
  renderWithProviders(<RouterProvider router={router} />);
  await screen.findByRole("heading", { level: 1 });
}

describe("Landing", () => {
  it("puts the value line, both actions and the floor plan in the first screen", async () => {
    await renderLanding();
    const hero = screen.getByRole("region", {
      name: screen.getByRole("heading", { level: 1 }).textContent ?? "",
    });
    expect(within(hero).getByRole("link", { name: /пилот/i }).getAttribute("href")).toBe("#pilot");
    expect(within(hero).getByRole("img", { name: /201/ })).toBeTruthy();
  });

  it("keeps the anchors in one nav on wide screens and a menu dialog on phones", async () => {
    await renderLanding();
    const navs = screen.getAllByRole("navigation", { hidden: true });
    for (const nav of navs) {
      expect(within(nav).getAllByRole("link", { hidden: true })).toHaveLength(4);
    }
    expect(screen.getByRole("button", { name: "Меню" }).getAttribute("aria-haspopup")).toBe(
      "dialog",
    );
  });

  it("routes from the far end of the corridor down to the door of 201", () => {
    expect(ROUTE_PATH).toMatch(/^M [\d.]+ [\d.]+ H [\d.]+ V [\d.]+$/);
  });

  it("moves between roles with the arrow keys and shows one list at a time", async () => {
    await renderLanding();
    const user = userEvent.setup();
    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(4);
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
    tabs[0]?.focus();
    await user.keyboard("{ArrowLeft}");
    expect(tabs[3]?.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[3]);
    await user.keyboard("{Home}");
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
    expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
  });

  it("shows the real grade history with the second entry linked to the first", async () => {
    await renderLanding();
    expect(screen.getByText("запись № 42 ссылается на № 41")).toBeTruthy();
  });
});
