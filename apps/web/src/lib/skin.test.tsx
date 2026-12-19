import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { skinOf, useOwnSkin, wearTheme } from "./skin";

const { shopApi } = vi.hoisted(() => ({ shopApi: { my: vi.fn() } }));
vi.mock("./authStore", () => ({ shopApi }));

const worn = () => document.documentElement.dataset["skin"];
const wearing = (theme: string | null) => ({ equipped: { theme, frame: null, portfolio: null } });

beforeEach(() => vi.resetAllMocks());
afterEach(() => {
  delete document.documentElement.dataset["skin"];
});

describe("shop themes on the site", () => {
  it("knows only the themes it has colours for", () => {
    expect(skinOf("theme.forest")).toBe("forest");
    expect(skinOf("theme.unknown")).toBeNull();
    expect(skinOf("frame.gold")).toBeNull();
    expect(skinOf(null)).toBeNull();
  });

  it("puts a theme on and takes it off at once", () => {
    wearTheme("theme.aurora");
    expect(worn()).toBe("aurora");
    wearTheme(null);
    expect(worn()).toBeUndefined();
  });

  it("wears the student's own theme and leaves nothing after sign-out", async () => {
    shopApi.my.mockResolvedValue(wearing("theme.cosmos"));
    const { unmount } = renderHook(() => useOwnSkin("s1"));
    await waitFor(() => expect(worn()).toBe("cosmos"));
    unmount();
    expect(worn()).toBeUndefined();
  });

  it("asks nothing for the staff, who have no shop", () => {
    renderHook(() => useOwnSkin(undefined));
    expect(shopApi.my).not.toHaveBeenCalled();
  });

  it("does not let a slow first answer undo a newer choice", async () => {
    let answer: (shop: unknown) => void = () => undefined;
    const first = new Promise((resolve) => (answer = resolve));
    shopApi.my.mockReturnValue(first);
    renderHook(() => useOwnSkin("s1"));
    wearTheme("theme.forest");
    answer(wearing(null));
    await first;
    await Promise.resolve();
    expect(worn()).toBe("forest");
  });

  it("keeps the usual colours when the shop does not answer", async () => {
    shopApi.my.mockRejectedValue(new Error("offline"));
    renderHook(() => useOwnSkin("s1"));
    await waitFor(() => expect(shopApi.my).toHaveBeenCalled());
    expect(worn()).toBeUndefined();
  });
});
