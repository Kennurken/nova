import { ApiError, type ShopOut } from "@nova/api-client";
import { screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/render";
import { Shop } from "./Shop";

const { shopApi, toast } = vi.hoisted(() => ({
  shopApi: { my: vi.fn(), buy: vi.fn(), equip: vi.fn() },
  toast: vi.fn(),
}));
vi.mock("../../lib/authStore", () => ({ shopApi }));
vi.mock("../../ui/Toast", () => ({ toast }));

function state(over: Partial<ShopOut> = {}): ShopOut {
  return {
    earned: 30,
    spent: 10,
    balance: 20,
    items: [
      { id: "theme.midnight", kind: "theme", price: 10, owned: true },
      { id: "theme.forest", kind: "theme", price: 20, owned: false },
      { id: "theme.aurora", kind: "theme", price: 30, owned: false },
      { id: "theme.cosmos", kind: "theme", price: 40, owned: false },
      { id: "frame.simple", kind: "frame", price: 10, owned: false },
      { id: "frame.silver", kind: "frame", price: 20, owned: false },
      { id: "frame.gold", kind: "frame", price: 30, owned: false },
      { id: "frame.neon", kind: "frame", price: 40, owned: false },
      { id: "portfolio.minimal", kind: "portfolio", price: 10, owned: false },
      { id: "portfolio.grid", kind: "portfolio", price: 20, owned: false },
      { id: "portfolio.magazine", kind: "portfolio", price: 30, owned: false },
      { id: "portfolio.gallery", kind: "portfolio", price: 40, owned: false },
    ],
    equipped: { theme: "theme.midnight", frame: null, portfolio: null },
    ...over,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  shopApi.my.mockResolvedValue(state());
});

describe("Shop", () => {
  it("shows the balance and the catalog grouped by kind", async () => {
    renderWithProviders(<Shop />);
    expect(await screen.findByText("Ночь")).toBeTruthy();
    expect(screen.getByText("30")).toBeTruthy(); // earned
    expect(screen.getByText("20")).toBeTruthy(); // balance
    expect(screen.getAllByText("Куплено")).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "Тема" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Рамка профиля" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Оформление портфолио" })).toBeTruthy();
  });

  it("draws every portfolio look and says in words what it changes", async () => {
    renderWithProviders(<Shop />);
    for (const look of ["minimal", "grid", "magazine", "gallery"]) {
      expect(await screen.findByTestId(`look-${look}`)).toBeTruthy();
    }
    expect(screen.getByText("Широкие карточки, которые листаются вбок.")).toBeTruthy();
    expect(screen.getByText(/Сами проекты и тексты остаются/)).toBeTruthy();
  });

  it("explains a balance gone negative without treating it as an error", async () => {
    shopApi.my.mockResolvedValue(state({ earned: 10, spent: 20, balance: -10 }));
    renderWithProviders(<Shop />);
    expect(await screen.findByText("-10")).toBeTruthy();
    expect(screen.getByText(/Баланс ушёл в минус/)).toBeTruthy();
  });

  it("buys an item and reflects the new balance and ownership", async () => {
    renderWithProviders(<Shop />);
    await screen.findByText("Ночь");
    shopApi.buy.mockResolvedValue(
      state({
        earned: 30,
        spent: 20,
        balance: 10,
        items: state().items.map((item) =>
          item.id === "theme.forest" ? { ...item, owned: true } : item,
        ),
      }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Купить «Лес»" }));
    expect(shopApi.buy).toHaveBeenCalledWith("theme.forest");
    await waitFor(() => expect(screen.getByText("10")).toBeTruthy());
    expect(toast).toHaveBeenCalledWith("Куплено: «Лес»");
  });

  it("wears and takes off an owned item", async () => {
    renderWithProviders(<Shop />);
    await screen.findByText("Ночь");
    shopApi.equip.mockResolvedValue(
      state({ equipped: { theme: null, frame: null, portfolio: null } }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Снять «Ночь»" }));
    expect(shopApi.equip).toHaveBeenCalledWith("theme", null);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Снять «Ночь»" })).toBeNull());
    expect(toast).toHaveBeenCalledWith("Снято: «Ночь»");
  });

  it("shows a human error when the server refuses the purchase", async () => {
    renderWithProviders(<Shop />);
    await screen.findByText("Ночь");
    shopApi.buy.mockRejectedValue(new ApiError(409, "no", "not_enough_points"));
    await userEvent.click(screen.getByRole("button", { name: "Купить «Лес»" }));
    expect(await screen.findByText("Не хватает баллов для этой покупки.")).toBeTruthy();
  });

  it("offers a retry when the shop fails to load", async () => {
    shopApi.my.mockRejectedValueOnce(new ApiError(0, "offline"));
    renderWithProviders(<Shop />);
    await userEvent.click(await screen.findByRole("button", { name: "Повторить" }));
    expect(await screen.findByText("Ночь")).toBeTruthy();
  });

  it("recolours the site the moment a bought theme is applied", async () => {
    const owned = state().items.map((item) =>
      item.id === "theme.forest" ? { ...item, owned: true } : item,
    );
    shopApi.my.mockResolvedValue(
      state({ items: owned, equipped: { theme: null, frame: null, portfolio: null } }),
    );
    shopApi.equip.mockResolvedValue(
      state({ items: owned, equipped: { theme: "theme.forest", frame: null, portfolio: null } }),
    );
    renderWithProviders(<Shop />);
    await userEvent.click(await screen.findByRole("button", { name: "Применить «Лес»" }));
    await waitFor(() => expect(document.documentElement.dataset["skin"]).toBe("forest"));
    delete document.documentElement.dataset["skin"];
  });
});
