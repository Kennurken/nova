import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../test/render";
import { clearToasts, toast, TOAST_VISIBLE_MS, Toaster } from "./Toast";

describe("Toaster", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    act(() => clearToasts());
    vi.useRealTimers();
  });

  it("is a status region that is there before the first toast", () => {
    renderWithProviders(<Toaster />);
    const region = screen.getByRole("status", { name: "Уведомления" });
    expect(region.childElementCount).toBe(0);
    act(() => void toast("План 2 этажа сохранён"));
    expect(region.textContent).toBe("План 2 этажа сохранён");
  });

  it("fades out after its time and is gone after the exit", () => {
    renderWithProviders(<Toaster />);
    act(() => void toast("Сохранено"));
    act(() => vi.advanceTimersByTime(TOAST_VISIBLE_MS));
    expect(screen.getByText("Сохранено").closest("[data-leaving]")).not.toBeNull();
    act(() => vi.advanceTimersByTime(200));
    expect(screen.queryByText("Сохранено")).toBeNull();
  });

  it("replaces the text of a toast with the same key and restarts its time", () => {
    renderWithProviders(<Toaster />);
    act(() => void toast("Оценка 80 сохранена", { key: "grade" }));
    act(() => vi.advanceTimersByTime(TOAST_VISIBLE_MS - 500));
    act(() => void toast("Оценка 91 сохранена", { key: "grade" }));
    expect(screen.queryByText("Оценка 80 сохранена")).toBeNull();
    expect(screen.getAllByText(/сохранена/)).toHaveLength(1);
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByText("Оценка 91 сохранена").closest("[data-leaving]")).toBeNull();
  });

  it("keeps at most three and sends the oldest away", () => {
    renderWithProviders(<Toaster />);
    act(() => {
      for (const n of [1, 2, 3, 4]) toast(`Тост ${n}`);
    });
    expect(screen.getByText("Тост 1").closest("[data-leaving]")).not.toBeNull();
    expect(screen.getByText("Тост 4").closest("[data-leaving]")).toBeNull();
  });

  it("waits while the pointer is over it", () => {
    renderWithProviders(<Toaster />);
    act(() => void toast("Сохранено"));
    fireEvent.pointerEnter(screen.getByRole("status"));
    act(() => vi.advanceTimersByTime(TOAST_VISIBLE_MS * 2));
    expect(screen.getByText("Сохранено").closest("[data-leaving]")).toBeNull();
    fireEvent.pointerLeave(screen.getByRole("status"));
    act(() => vi.advanceTimersByTime(TOAST_VISIBLE_MS));
    expect(screen.getByText("Сохранено").closest("[data-leaving]")).not.toBeNull();
  });

  it("drops its toasts when the shell goes away", () => {
    const { unmount } = renderWithProviders(<Toaster />);
    act(() => void toast("Сохранено"));
    unmount();
    renderWithProviders(<Toaster />);
    expect(screen.queryByText("Сохранено")).toBeNull();
  });
});
