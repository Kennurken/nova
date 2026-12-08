import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/render";
import { HomeBlock, HomeGrid } from "./HomeBlock";

vi.mock("../../lib/useAuth", () => ({
  useAuth: () => ({ status: "signed-in", me: { session_id: "s1" } }),
}));

describe("HomeBlock", () => {
  it("titles itself with an h2 and shows its content when ready", () => {
    renderWithProviders(
      <HomeBlock index={0} title="Сегодня" state="ready">
        <p>Пары</p>
      </HomeBlock>,
    );
    expect(screen.getByRole("heading", { level: 2, name: "Сегодня" })).toBeTruthy();
    expect(screen.getByText("Пары")).toBeTruthy();
  });

  it("is busy while loading and shows the skeleton, not the content", () => {
    const { container } = renderWithProviders(
      <HomeBlock index={1} title="Сегодня" state="loading" skeleton={<i data-testid="sk" />}>
        <p>Пары</p>
      </HomeBlock>,
    );
    expect(container.querySelector("section")?.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByTestId("sk")).toBeTruthy();
    expect(screen.queryByText("Пары")).toBeNull();
    expect(screen.getByText("Загрузка блока: Сегодня")).toBeTruthy();
  });

  it("offers a retry in the error state", async () => {
    const onRetry = vi.fn();
    renderWithProviders(<HomeBlock index={0} title="Сегодня" state="error" onRetry={onRetry} />);
    expect(screen.getByRole("alert")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Повторить" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("shows the empty title, text and action", () => {
    renderWithProviders(
      <HomeBlock
        index={0}
        title="Сегодня"
        state="empty"
        empty={{
          title: "Пар нет",
          text: "Отдыхайте",
          action: <button type="button">Неделя</button>,
        }}
      />,
    );
    expect(screen.getByText("Пар нет")).toBeTruthy();
    expect(screen.getByText("Отдыхайте")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Неделя" })).toBeTruthy();
  });

  it("puts the gradient classes on the tile and hero tones", () => {
    const { container } = renderWithProviders(
      <HomeGrid>
        <HomeBlock index={0} title="A" state="ready" tone="tile" />
        <HomeBlock index={1} title="B" state="ready" tone="hero" />
      </HomeGrid>,
    );
    const [tile, hero] = [...container.querySelectorAll("section")];
    expect(tile?.className).toContain("bg-grad-tile");
    expect(tile?.querySelector(".bg-grad-accent")).toBeTruthy();
    expect(hero?.className).toContain("bg-grad-hero");
    expect(hero?.className).toContain("text-on-grad");
  });
});
