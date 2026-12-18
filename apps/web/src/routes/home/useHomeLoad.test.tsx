import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { LocaleProvider, useLocale } from "../../lib/i18n";
import { useHomeLoad } from "./useHomeLoad";

vi.mock("../../lib/authStore", () => ({
  authApi: {},
  structureApi: {},
  gradesApi: {},
  studentsApi: {},
  profilesApi: {},
  ratingsApi: {},
  forecastApi: {},
}));

const wrapper = ({ children }: { children: ReactNode }) => (
  <LocaleProvider>{children}</LocaleProvider>
);

describe("useHomeLoad", () => {
  it("loads again on a language switch and keeps the old content meanwhile", async () => {
    let answer: (value: string) => void = () => {};
    const load = vi.fn(
      (): Promise<string> =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const { result } = renderHook(
      () => ({ block: useHomeLoad(() => load(), []), locale: useLocale() }),
      { wrapper },
    );
    expect(result.current.block.state).toBe("loading");
    await act(async () => answer("Алгоритмы"));
    expect(result.current.block).toMatchObject({ state: "ready", data: "Алгоритмы" });

    act(() => result.current.locale.setLocale("kk"));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    // No skeleton while the Kazakh names are on their way.
    expect(result.current.block).toMatchObject({ state: "ready", data: "Алгоритмы" });
    await act(async () => answer("Алгоритмдер"));
    expect(result.current.block).toMatchObject({ state: "ready", data: "Алгоритмдер" });
  });

  it("shows the skeleton again on a retry", async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue("ok");
    const { result } = renderHook(() => useHomeLoad(() => load(), []), { wrapper });
    await waitFor(() => expect(result.current.state).toBe("error"));
    act(() => result.current.retry());
    expect(result.current.state).toBe("loading");
    await waitFor(() => expect(result.current.state).toBe("ready"));
  });
});
