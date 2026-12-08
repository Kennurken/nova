import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Me } from "@nova/api-client";
import { renderWithProviders } from "../../test/render";
import { Home } from "./Home";
import { resetHomeEntrance } from "./entrance";

let current: Me;
vi.mock("../../lib/useAuth", () => ({ useAuth: () => ({ status: "signed-in", me: current }) }));
// The hero has its own data and is covered apart from the role switch.
vi.mock("./HomeHero", () => ({ HomeHero: () => <h1>hero</h1> }));
// Role pages own their data and links (covered by their own tests); here only the switch matters.
vi.mock("./student/StudentHome", () => ({ default: () => <h2>Главная студента</h2> }));
vi.mock("./teacher/TeacherHome", () => ({ default: () => <h2>Главная преподавателя</h2> }));
vi.mock("./curator/CuratorHome", () => ({ default: () => <h2>Главная куратора</h2> }));
vi.mock("./admin/AdminHome", () => ({ default: () => <h2>Главная администратора</h2> }));

const meAs = (role: Me["role"]): Me => ({
  id: "1",
  kind: "user",
  login: "x",
  full_name: "Иванов Иван Иванович",
  role,
  university_id: "u",
  university: { id: "u", slug: "demo", name: "Nova University" },
  session_id: `s-${role}`,
});

const cases: readonly (readonly [Me["role"], string])[] = [
  ["student", "Главная студента"],
  ["group_leader", "Главная студента"],
  ["teacher", "Главная преподавателя"],
  ["curator", "Главная куратора"],
  ["dean_office", "Главная администратора"],
  ["rectorate", "Главная администратора"],
  ["university_admin", "Главная администратора"],
];

describe("Home", () => {
  beforeEach(() => resetHomeEntrance());

  it.each(cases)("shows the %s page", async (role, title) => {
    current = meAs(role);
    renderWithProviders(<Home />);
    expect(screen.getByText("hero")).toBeTruthy();
    expect(await screen.findByRole("heading", { level: 2, name: title })).toBeTruthy();
  });
});
