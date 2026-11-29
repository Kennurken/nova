/**
 * Loop breaker: keeps the team's agents from talking to each other forever.
 *
 * Two independent limits.
 *
 * Streak, per channel or thread (the key). Counts bot messages in a row
 * since the last human message there: this bot's own and every teammate's,
 * whether they were addressed to this bot or not. When an addressed agent
 * message arrives and the streak has reached maxConsecutiveBotMessages,
 * agent delivery in that key stops until a human writes there or
 * cooldownMinutes pass since the trip. A streak that is not tripped also
 * lapses after cooldownMinutes without bot messages, so unrelated bot posts
 * spread over a day don't add up to a trip.
 *
 * Pair, across all channels. At most maxPairMessagesPer10Min deliveries from
 * one teammate bot to this bot in any 10 minutes. Human messages don't
 * reset it: it is the hard cap behind the streak.
 *
 * A verdict says `first: true` once per episode of each limit, so the bridge
 * reacts and tells the model only once.
 */

import type { Clock } from "./clock.ts";
import type { LoopSettings } from "./config.ts";

export const PAIR_WINDOW_MS = 10 * 60_000;

export type LoopReason = "consecutive" | "pair";

export type LoopVerdict =
  | { ok: true }
  /** count: the streak length (consecutive) or deliveries in the window (pair). */
  | { ok: false; reason: LoopReason; first: boolean; count: number };

type Streak = {
  count: number;
  lastBotAt: number;
  trippedAt: number | undefined;
  notified: boolean;
};

export class LoopBreaker {
  private readonly streaks = new Map<string, Streak>();
  private readonly deliveries = new Map<string, number[]>();
  private readonly pairNotified = new Set<string>();
  private readonly cooldownMs: number;

  constructor(
    private readonly settings: LoopSettings,
    private readonly now: Clock = Date.now,
  ) {
    this.cooldownMs = settings.cooldownMinutes * 60_000;
  }

  /** A bot message (this bot's own or a teammate's) was posted in `key`. */
  noteBotMessage(key: string): void {
    const now = this.now();
    const streak = this.current(key, now);
    streak.count += 1;
    streak.lastBotAt = now;
  }

  /** A human posted in `key`: the streak there and any trip end. */
  noteHumanMessage(key: string): void {
    this.streaks.delete(key);
  }

  /** Bot messages in a row in `key`, as the breaker sees them now. */
  streak(key: string): number {
    return this.live(key, this.now())?.count ?? 0;
  }

  /** Whether agent delivery in `key` is stopped right now. */
  isTripped(key: string): boolean {
    return this.live(key, this.now())?.trippedAt !== undefined;
  }

  /**
   * May this agent message, addressed to this bot, reach the model? Call it
   * after noteBotMessage for the same message. An admitted message counts
   * toward the pair limit; a refused one doesn't.
   */
  admit(key: string, senderId: string): LoopVerdict {
    const now = this.now();
    const streak = this.current(key, now);
    if (streak.trippedAt !== undefined || streak.count >= this.settings.maxConsecutiveBotMessages) {
      streak.trippedAt ??= now;
      const first = !streak.notified;
      streak.notified = true;
      return { ok: false, reason: "consecutive", first, count: streak.count };
    }

    const recent = (this.deliveries.get(senderId) ?? []).filter((at) => now - at < PAIR_WINDOW_MS);
    if (recent.length >= this.settings.maxPairMessagesPer10Min) {
      this.deliveries.set(senderId, recent);
      const first = !this.pairNotified.has(senderId);
      this.pairNotified.add(senderId);
      return { ok: false, reason: "pair", first, count: recent.length };
    }
    recent.push(now);
    this.deliveries.set(senderId, recent);
    this.pairNotified.delete(senderId);
    return { ok: true };
  }

  /** The streak for `key` if it is still alive; a lapsed one is forgotten. */
  private live(key: string, now: number): Streak | undefined {
    const streak = this.streaks.get(key);
    if (!streak) return undefined;
    const since = streak.trippedAt ?? streak.lastBotAt;
    if (now - since >= this.cooldownMs) {
      this.streaks.delete(key);
      return undefined;
    }
    return streak;
  }

  private current(key: string, now: number): Streak {
    let streak = this.live(key, now);
    if (!streak) {
      streak = { count: 0, lastBotAt: now, trippedAt: undefined, notified: false };
      this.streaks.set(key, streak);
    }
    return streak;
  }
}
