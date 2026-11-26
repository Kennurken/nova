/**
 * Canned replies for people outside the team. The bridge answers them itself,
 * so their messages never cost the model any context.
 *
 * Each person gets at most one reply per cooldown; everything they send in
 * between is dropped without a word.
 */

import type { Clock, Random } from "./clock.ts";
import type { OutsiderSettings } from "./config.ts";

/** One line from a non-empty list; random() is expected in [0, 1). */
export function pickLine(lines: readonly string[], random: Random): string {
  if (lines.length === 0) throw new Error("pickLine needs at least one line");
  const i = Math.min(lines.length - 1, Math.max(0, Math.floor(random() * lines.length)));
  return lines[i]!;
}

export class OutsiderReplies {
  private readonly lastReplyAt = new Map<string, number>();
  private readonly cooldownMs: number;

  constructor(
    private readonly settings: Pick<OutsiderSettings, "cooldownMinutes" | "replies">,
    private readonly now: Clock = Date.now,
    private readonly random: Random = Math.random,
  ) {
    this.cooldownMs = settings.cooldownMinutes * 60_000;
  }

  /** A line to send to this person, or null while they are on cooldown. Taking a line starts the cooldown. */
  take(userId: string): string | null {
    const now = this.now();
    this.forgetExpired(now);
    if (this.lastReplyAt.has(userId)) return null;
    this.lastReplyAt.set(userId, now);
    return pickLine(this.settings.replies, this.random);
  }

  /** People currently on cooldown. */
  get size(): number {
    return this.lastReplyAt.size;
  }

  private forgetExpired(now: number): void {
    for (const [userId, at] of this.lastReplyAt) {
      if (now - at >= this.cooldownMs) this.lastReplyAt.delete(userId);
    }
  }
}
