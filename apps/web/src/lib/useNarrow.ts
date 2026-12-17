import { useSyncExternalStore } from "react";

const NARROW = "(max-width: 899.98px)";

function subscribeNarrow(onChange: () => void) {
  const query = typeof window.matchMedia === "function" ? window.matchMedia(NARROW) : null;
  query?.addEventListener("change", onChange);
  return () => query?.removeEventListener("change", onChange);
}

/** True below the `stack` breakpoint (900 px), live. */
export function useNarrow(): boolean {
  return useSyncExternalStore(
    subscribeNarrow,
    () => (typeof window.matchMedia === "function" ? window.matchMedia(NARROW).matches : false),
    () => false,
  );
}
