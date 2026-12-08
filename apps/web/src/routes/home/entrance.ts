import { createContext, useContext, useEffect, useState } from "react";
import { getSnapshot, subscribe } from "../../lib/authStore";
import { prefersReducedMotion } from "../../lib/motion";
import { useAuth } from "../../lib/useAuth";

/*
 * The home page plays its entrance (hero lines, block cascade, count-up numbers) once per
 * sign-in: the first time home renders in a session. Coming back to home in the same
 * session shows everything at once. The session is remembered in this module, not in
 * storage, so a new tab or a new sign-in plays it again.
 */
let playedFor: string | null = null;

// Signing out forgets it, so the next sign-in (even as the same person) plays it again.
subscribe(() => {
  if (getSnapshot().status === "signed-out") playedFor = null;
});

/** Forgets that the entrance was played. Used on sign-out and in tests. */
export function resetHomeEntrance(): void {
  playedFor = null;
}

/** Provided by `Home`, so a block that appears late (lazy chunk, slow data) still sees the first decision. */
export const HomeEntranceContext = createContext<boolean | null>(null);

/**
 * Decides once, at the first render of home in this session, and holds that answer for as
 * long as the component lives. The session is marked as played after mount, so every part
 * of the first render agrees. `Home` calls this and hands the answer down by context.
 */
export function useHomeEntranceOwner(): boolean {
  const { me } = useAuth();
  const sessionId = me?.session_id ?? null;
  const [play] = useState(
    () => sessionId !== null && playedFor !== sessionId && !prefersReducedMotion(),
  );
  useEffect(() => {
    if (sessionId) playedFor = sessionId;
  }, [sessionId]);
  return play;
}

/**
 * True only for the first home render after a sign-in; false when returning to home in the
 * same session and under `prefers-reduced-motion`. Blocks and numbers read it to decide
 * between "play the entrance" and "show the final state now".
 */
export function useHomeEntrance(): boolean {
  const inherited = useContext(HomeEntranceContext);
  const own = useHomeEntranceOwner();
  return inherited ?? own;
}
