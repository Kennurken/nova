/**
 * A tab opened before a deploy still holds the old build: its lazy chunks carry hashes the
 * new deploy no longer serves, so the first lazy screen fails with "Importing a module
 * script failed" (Safari) or "Failed to fetch dynamically imported module" (Chromium).
 * The cure is a fresh page. We reload once on our own; a second failure inside the window
 * means the chunk is really broken, and the route error screen takes over instead of a loop.
 */

const KEY = "nova.chunk-reload";
const WINDOW_MS = 30_000;

const CHUNK_ERROR =
  /Importing a module script failed|Failed to fetch dynamically imported module|error loading dynamically imported module|Unable to preload CSS/i;

export function isChunkLoadError(error: unknown): boolean {
  return error instanceof Error && CHUNK_ERROR.test(error.message);
}

type Store = Pick<Storage, "getItem" | "setItem">;

/** Reload the page for the new build, unless we already did a moment ago. True when reloading. */
export function reloadForNewBuild(
  store: Store | undefined = globalThis.sessionStorage,
  now: number = Date.now(),
  reload: () => void = () => window.location.reload(),
): boolean {
  try {
    const last = Number(store?.getItem(KEY));
    if (last && now - last < WINDOW_MS) return false;
    store?.setItem(KEY, String(now));
  } catch {
    // Storage closed (private mode): without a guard a reload could loop, so do not reload.
    return false;
  }
  reload();
  return true;
}

/** Wrap a lazy import: a chunk of an older build reloads the page instead of failing. */
export function withReload<T>(
  load: () => Promise<T>,
  reload = reloadForNewBuild,
): () => Promise<T> {
  return () =>
    load().catch((error: unknown) => {
      // The page is going away: keep the screen in its loading state until it does.
      if (isChunkLoadError(error) && reload()) return new Promise<T>(() => {});
      throw error;
    });
}
