import { screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../test/render";
import { NavList } from "./Nav";

const { me } = vi.hoisted(() => ({
  me: { current: { kind: "user", role: "teacher" } as { kind: string; role: string } },
}));
vi.mock("../lib/useAuth", () => ({ useAuth: () => ({ status: "signed-in", me: me.current }) }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));

describe("NavList", () => {
  it("hides the shop entry from a role without shop:use", () => {
    me.current = { kind: "user", role: "teacher" };
    renderWithProviders(<NavList variant="sidebar" />);
    expect(screen.queryByRole("link", { name: "Магазин" })).toBeNull();
  });

  it("shows the shop entry to a student", () => {
    me.current = { kind: "user", role: "student" };
    renderWithProviders(<NavList variant="sidebar" />);
    expect(screen.getByRole("link", { name: "Магазин" })).toBeTruthy();
  });

  it("shows the shop entry to a group leader too", () => {
    me.current = { kind: "user", role: "group_leader" };
    renderWithProviders(<NavList variant="sidebar" />);
    expect(screen.getByRole("link", { name: "Магазин" })).toBeTruthy();
  });
});
