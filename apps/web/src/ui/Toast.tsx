import { motion } from "@nova/ui-tokens";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useT } from "../lib/i18n";
import { CheckIcon } from "./icons";

/**
 * Toasts (docs/plans/FRONTEND.md, FE9): a short confirmation at the bottom right,
 * 240 ms in, 160 ms out, read out politely by a `role="status"` region.
 *
 *   toast(t("toast.planSaved", { floor: 2 }), { key: "plan" });
 *
 * Call `toast()` from anywhere; `<Toaster />` sits once in the cabinet shell. A toast
 * with the `key` of one still on screen replaces its text and restarts its timer
 * instead of stacking: ten grades typed in a row give one toast, not ten.
 */

/** How long a toast stays, ms. Paused while the pointer is over it or the tab is hidden. */
export const TOAST_VISIBLE_MS = 4000;
/** The most toasts on screen; a fourth sends the oldest away. */
const MAX_TOASTS = 3;

export interface ToastItem {
  id: number;
  key: string;
  text: string;
  /** Bumped when a toast with the same key replaces the text: restarts the timer. */
  version: number;
  leaving: boolean;
}

let items: readonly ToastItem[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function emit(next: readonly ToastItem[]) {
  items = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const snapshot = () => items;

/** Fades a toast out (160 ms), then drops it. */
export function dismissToast(id: number) {
  const item = items.find((candidate) => candidate.id === id);
  if (!item || item.leaving) return;
  emit(
    items.map((candidate) => (candidate.id === id ? { ...candidate, leaving: true } : candidate)),
  );
  setTimeout(() => emit(items.filter((candidate) => candidate.id !== id)), motion.exit);
}

/** Shows a confirmation. Returns the toast's id. */
export function toast(text: string, options: { key?: string } = {}): number {
  const key = options.key ?? `toast-${nextId}`;
  const same = items.find((item) => item.key === key && !item.leaving);
  if (same) {
    emit(
      items.map((item) =>
        item.id === same.id ? { ...item, text, version: item.version + 1 } : item,
      ),
    );
    return same.id;
  }
  const fresh: ToastItem = { id: nextId++, key, text, version: 0, leaving: false };
  emit([...items, fresh]);
  const live = items.filter((item) => !item.leaving);
  const oldest = live[0];
  if (live.length > MAX_TOASTS && oldest) dismissToast(oldest.id);
  return fresh.id;
}

/** Drops every toast at once, without the exit. For tests and sign-out. */
export function clearToasts() {
  emit([]);
}

function subscribeHidden(onChange: () => void) {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}

function ToastCard({ item, paused }: { item: ToastItem; paused: boolean }) {
  // The timer starts over when the text is replaced or the pause ends.
  useEffect(() => {
    if (paused || item.leaving) return;
    const timer = setTimeout(() => dismissToast(item.id), TOAST_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [item.id, item.version, item.leaving, paused]);

  return (
    <div
      data-leaving={item.leaving || undefined}
      className="nova-toast pointer-events-auto flex w-full max-w-[360px] items-start gap-10 rounded-md border border-line bg-surface px-16 py-12 text-body text-ink shadow-[0_12px_32px_-12px_rgb(16_24_40/0.3)]"
    >
      <span aria-hidden="true" className="flex h-lh shrink-0 items-center text-free">
        <CheckIcon />
      </span>
      <p className="min-w-0 text-pretty wrap-anywhere">{item.text}</p>
    </div>
  );
}

/** The toast stack. Rendered once, in the cabinet shell. */
export function Toaster() {
  const t = useT();
  const list = useSyncExternalStore(subscribe, snapshot, snapshot);
  const hidden = useSyncExternalStore(
    subscribeHidden,
    () => document.visibilityState === "hidden",
    () => false,
  );
  const [hovered, setHovered] = useState(false);
  // Leaving the cabinet (sign-out) takes its toasts along: none waits for the next person.
  useEffect(() => clearToasts, []);

  // The region is always in the page, so screen readers hear the first toast too.
  return (
    <div
      role="status"
      aria-label={t("toast.region")}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      className="pointer-events-none fixed inset-x-16 bottom-[calc(16px+var(--safe-bottom))] z-10 grid justify-items-end gap-8 stack:left-auto stack:right-24 stack:bottom-24 stack:w-[360px]"
    >
      {list.map((item) => (
        <ToastCard key={item.id} item={item} paused={hovered || hidden} />
      ))}
    </div>
  );
}
