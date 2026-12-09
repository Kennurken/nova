import { describe, expect, it, vi } from "vitest";
import { isChunkLoadError, reloadForNewBuild, withReload } from "./chunkReload";

function memoryStore() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

describe("isChunkLoadError", () => {
  it("knows the Safari, Chromium and Firefox wording", () => {
    expect(isChunkLoadError(new TypeError("Importing a module script failed."))).toBe(true);
    expect(
      isChunkLoadError(new TypeError("Failed to fetch dynamically imported module: /assets/x.js")),
    ).toBe(true);
    expect(isChunkLoadError(new TypeError("error loading dynamically imported module"))).toBe(true);
  });

  it("leaves other errors alone", () => {
    expect(isChunkLoadError(new Error("boom"))).toBe(false);
    expect(isChunkLoadError("Importing a module script failed")).toBe(false);
  });
});

describe("reloadForNewBuild", () => {
  it("reloads once, then refuses inside the window and again after it", () => {
    const store = memoryStore();
    const reload = vi.fn();
    expect(reloadForNewBuild(store, 1_000, reload)).toBe(true);
    expect(reloadForNewBuild(store, 20_000, reload)).toBe(false);
    expect(reloadForNewBuild(store, 40_000, reload)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("does not reload when storage throws", () => {
    const reload = vi.fn();
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {},
    };
    expect(reloadForNewBuild(broken, 1_000, reload)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});

describe("withReload", () => {
  it("passes a loaded module through", async () => {
    await expect(
      withReload(
        async () => 42,
        () => true,
      )(),
    ).resolves.toBe(42);
  });

  it("reloads on a stale chunk and never settles", async () => {
    const reload = vi.fn(() => true);
    const load = withReload(
      () => Promise.reject(new TypeError("Importing a module script failed.")),
      reload,
    );
    const settled = vi.fn();
    void load().then(settled, settled);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(reload).toHaveBeenCalledOnce();
    expect(settled).not.toHaveBeenCalled();
  });

  it("rethrows when it already reloaded or the error is not a chunk", async () => {
    const stale = new TypeError("Importing a module script failed.");
    await expect(
      withReload(
        () => Promise.reject(stale),
        () => false,
      )(),
    ).rejects.toBe(stale);
    const other = new Error("boom");
    const reload = vi.fn(() => true);
    await expect(withReload(() => Promise.reject(other), reload)()).rejects.toBe(other);
    expect(reload).not.toHaveBeenCalled();
  });
});
