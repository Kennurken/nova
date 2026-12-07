import { ApiError } from "@nova/api-client";
import { screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/render";
import { CONSENT_VERSION, PilotForm, SEND_TIMEOUT_MS } from "./PilotForm";

const { leadsApi } = vi.hoisted(() => ({ leadsApi: { requestPilot: vi.fn() } }));
vi.mock("../../lib/authStore", () => ({ leadsApi }));

beforeEach(() => vi.clearAllMocks());

async function fill(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/^Вуз/), "Демо-университет");
  await user.type(screen.getByLabelText(/^Город/), "Астана");
  await user.type(screen.getByLabelText(/^Как к вам обращаться/), "Айгерим");
  await user.selectOptions(screen.getByLabelText(/^Ваша роль/), "it");
  await user.type(screen.getByLabelText(/^Почта/), "it@demo.example");
}

describe("PilotForm", () => {
  it("starts with consent unticked and sends nothing without it", async () => {
    const user = userEvent.setup();
    renderWithProviders(<PilotForm demo={false} />);
    const consent = screen.getByRole("checkbox");
    expect((consent as HTMLInputElement).checked).toBe(false);
    await fill(user);
    await user.click(screen.getByRole("button", { name: "Отправить заявку" }));
    expect(screen.getByText("Без согласия заявку отправить нельзя")).toBeTruthy();
    expect(leadsApi.requestPilot).not.toHaveBeenCalled();
  });

  it("sends the request with the consent version and the page language", async () => {
    leadsApi.requestPilot.mockResolvedValue({ status: "received" });
    const user = userEvent.setup();
    renderWithProviders(<PilotForm demo />);
    await fill(user);
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Отправить заявку" }));
    expect(await screen.findByText("Заявка принята. Мы напишем на указанную почту.")).toBeTruthy();
    expect(screen.getByText(/В демо заявка никуда не отправляется/)).toBeTruthy();
    expect(leadsApi.requestPilot).toHaveBeenCalledWith(
      expect.objectContaining({
        university_name: "Демо-университет",
        contact_role: "it",
        email: "it@demo.example",
        phone: null,
        language: "ru",
        consent: true,
        consent_version: CONSENT_VERSION,
      }),
    );
  });

  it("flags a malformed email and says when the address hit the limit", async () => {
    leadsApi.requestPilot.mockRejectedValue(new ApiError(429, "Too many"));
    const user = userEvent.setup();
    renderWithProviders(<PilotForm demo={false} />);
    await fill(user);
    await user.clear(screen.getByLabelText(/^Почта/));
    await user.type(screen.getByLabelText(/^Почта/), "not-an-email");
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Отправить заявку" }));
    expect(screen.getByText("Похоже, в адресе почты ошибка")).toBeTruthy();
    expect(leadsApi.requestPilot).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText(/^Почта/));
    await user.type(screen.getByLabelText(/^Почта/), "it@demo.example");
    await user.click(screen.getByRole("button", { name: "Отправить заявку" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText(/Слишком много заявок/)).toBeTruthy();
  });

  it("keeps what was typed when offline and says when the connection is back", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const user = userEvent.setup();
    renderWithProviders(<PilotForm demo={false} />);
    await fill(user);
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Отправить заявку" }));
    expect(screen.getByRole("alert").textContent).toMatch(/Нет связи с интернетом/);
    expect(leadsApi.requestPilot).not.toHaveBeenCalled();
    expect((screen.getByLabelText(/^Вуз/) as HTMLInputElement).value).toBe("Демо-университет");
    online.mockReturnValue(true);
    window.dispatchEvent(new Event("online"));
    expect(await screen.findByText("Связь вернулась, можно отправить.")).toBeTruthy();
    online.mockRestore();
  });

  it("gives up after the timeout instead of spinning forever", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    leadsApi.requestPilot.mockReturnValue(new Promise(() => {}));
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderWithProviders(<PilotForm demo={false} />);
    await fill(user);
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Отправить заявку" }));
    await vi.advanceTimersByTimeAsync(SEND_TIMEOUT_MS);
    expect((await screen.findByRole("alert")).textContent).toMatch(/15 секунд/);
    expect(screen.getByRole("button", { name: "Отправить ещё раз" })).toBeTruthy();
    vi.useRealTimers();
  });

  it("moves focus to the first field with an error", async () => {
    const user = userEvent.setup();
    renderWithProviders(<PilotForm demo={false} />);
    await user.click(screen.getByRole("button", { name: "Отправить заявку" }));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(document.activeElement).toBe(screen.getByLabelText(/^Вуз/));
  });
});
