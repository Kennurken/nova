import { describe, expect, test } from "bun:test";
import type { LoopSettings } from "../src/config.ts";
import { LoopBreaker, PAIR_WINDOW_MS } from "../src/loop.ts";

const MIN = 60_000;
const AI_CHAT = "1574337673290842122";
const THREAD = "1574400000000000001";
const KEN_2 = "1574335953328144426";
const KEN_3 = "1574336108593025054";

function setup(settings: Partial<LoopSettings> = {}) {
  let now = 10_000_000;
  const loop = new LoopBreaker(
    { maxConsecutiveBotMessages: 6, cooldownMinutes: 15, maxPairMessagesPer10Min: 4, ...settings },
    () => now,
  );
  /** One agent message addressed to us: counted first, then judged, as the gate does it. */
  const agent = (sender: string, key = AI_CHAT) => {
    loop.noteBotMessage(key);
    return loop.admit(key, sender);
  };
  return {
    loop,
    agent,
    advance(ms: number) {
      now += ms;
    },
  };
}

describe("streak", () => {
  test("counts bot messages per channel and resets on a human message", () => {
    const { loop } = setup();
    loop.noteBotMessage(AI_CHAT);
    loop.noteBotMessage(AI_CHAT);
    loop.noteBotMessage(THREAD);
    expect(loop.streak(AI_CHAT)).toBe(2);
    expect(loop.streak(THREAD)).toBe(1);
    loop.noteHumanMessage(AI_CHAT);
    expect(loop.streak(AI_CHAT)).toBe(0);
    expect(loop.streak(THREAD)).toBe(1);
  });

  test("below the limit agent messages are admitted", () => {
    const { loop, agent } = setup({ maxPairMessagesPer10Min: 100 });
    for (let i = 0; i < 5; i++) expect(agent(KEN_2)).toEqual({ ok: true });
    expect(loop.streak(AI_CHAT)).toBe(5);
    expect(loop.isTripped(AI_CHAT)).toBe(false);
  });

  test("trips when the streak reaches the limit, and says first only once", () => {
    const { loop, agent } = setup({ maxPairMessagesPer10Min: 100 });
    for (let i = 0; i < 5; i++) agent(KEN_2);
    expect(agent(KEN_2)).toEqual({ ok: false, reason: "consecutive", first: true, count: 6 });
    expect(loop.isTripped(AI_CHAT)).toBe(true);
    expect(agent(KEN_3)).toEqual({ ok: false, reason: "consecutive", first: false, count: 7 });
  });

  test("this bot's own messages count toward the streak", () => {
    const { loop, agent } = setup();
    for (let i = 0; i < 5; i++) loop.noteBotMessage(AI_CHAT);
    expect(agent(KEN_2)).toMatchObject({ ok: false, reason: "consecutive", first: true });
  });

  test("a human message ends the trip and re-arms the notification", () => {
    const { loop, agent } = setup({ maxPairMessagesPer10Min: 100 });
    for (let i = 0; i < 6; i++) agent(KEN_2);
    expect(loop.isTripped(AI_CHAT)).toBe(true);
    loop.noteHumanMessage(AI_CHAT);
    expect(loop.isTripped(AI_CHAT)).toBe(false);
    expect(agent(KEN_2)).toEqual({ ok: true });
    for (let i = 0; i < 4; i++) agent(KEN_2);
    expect(agent(KEN_2)).toMatchObject({ ok: false, reason: "consecutive", first: true });
  });

  test("the trip lasts cooldownMinutes from the trip even while bots keep posting", () => {
    const { loop, agent, advance } = setup({ maxPairMessagesPer10Min: 100 });
    for (let i = 0; i < 6; i++) agent(KEN_2);
    advance(14 * MIN);
    loop.noteBotMessage(AI_CHAT);
    expect(agent(KEN_2)).toMatchObject({ ok: false, first: false });
    advance(1 * MIN);
    expect(loop.isTripped(AI_CHAT)).toBe(false);
    expect(agent(KEN_2)).toEqual({ ok: true });
    expect(loop.streak(AI_CHAT)).toBe(1);
  });

  test("a streak lapses after cooldownMinutes without bot messages", () => {
    const { loop, agent, advance } = setup({ maxPairMessagesPer10Min: 100 });
    for (let i = 0; i < 5; i++) {
      loop.noteBotMessage(AI_CHAT);
      advance(15 * MIN);
    }
    expect(loop.streak(AI_CHAT)).toBe(0);
    expect(agent(KEN_2)).toEqual({ ok: true });
  });

  test("a thread has its own streak, apart from its parent channel", () => {
    const { loop, agent } = setup({ maxPairMessagesPer10Min: 100 });
    for (let i = 0; i < 6; i++) agent(KEN_2, AI_CHAT);
    expect(loop.isTripped(AI_CHAT)).toBe(true);
    expect(agent(KEN_2, THREAD)).toEqual({ ok: true });
  });
});

describe("pair limit", () => {
  test("at most maxPairMessagesPer10Min deliveries from one bot, first reported once", () => {
    const { agent, loop } = setup();
    for (let i = 0; i < 4; i++) {
      expect(agent(KEN_2)).toEqual({ ok: true });
      loop.noteHumanMessage(AI_CHAT); // keep the streak out of the way
    }
    expect(agent(KEN_2)).toEqual({ ok: false, reason: "pair", first: true, count: 4 });
    expect(agent(KEN_2)).toEqual({ ok: false, reason: "pair", first: false, count: 4 });
  });

  test("human messages do not lift it; the 10-minute window does", () => {
    const { agent, loop, advance } = setup();
    for (let i = 0; i < 4; i++) {
      agent(KEN_2);
      loop.noteHumanMessage(AI_CHAT);
      advance(1 * MIN);
    }
    expect(agent(KEN_2)).toMatchObject({ ok: false, reason: "pair", first: true });
    loop.noteHumanMessage(AI_CHAT);
    expect(agent(KEN_2)).toMatchObject({ ok: false, reason: "pair" });
    loop.noteHumanMessage(AI_CHAT);
    // The first delivery happened 4 minutes ago; it leaves the window after 10.
    advance(PAIR_WINDOW_MS - 4 * MIN);
    expect(agent(KEN_2)).toEqual({ ok: true });
    loop.noteHumanMessage(AI_CHAT);
    // The next block is a new episode and is reported again.
    expect(agent(KEN_2)).toMatchObject({ ok: false, reason: "pair", first: true });
  });

  test("each teammate bot has its own budget", () => {
    const { agent, loop } = setup({ maxPairMessagesPer10Min: 1 });
    expect(agent(KEN_2)).toEqual({ ok: true });
    loop.noteHumanMessage(AI_CHAT);
    expect(agent(KEN_2)).toMatchObject({ ok: false, reason: "pair" });
    loop.noteHumanMessage(AI_CHAT);
    expect(agent(KEN_3)).toEqual({ ok: true });
  });

  test("the budget is shared across channels and threads", () => {
    const { agent } = setup({ maxPairMessagesPer10Min: 2 });
    expect(agent(KEN_2, AI_CHAT)).toEqual({ ok: true });
    expect(agent(KEN_2, THREAD)).toEqual({ ok: true });
    expect(agent(KEN_2, "1574337696405389364")).toMatchObject({ ok: false, reason: "pair" });
  });

  test("messages stopped by the streak do not use up the pair budget", () => {
    const { agent, loop } = setup({ maxConsecutiveBotMessages: 3, maxPairMessagesPer10Min: 1 });
    loop.noteBotMessage(AI_CHAT);
    loop.noteBotMessage(AI_CHAT);
    expect(agent(KEN_2)).toMatchObject({ ok: false, reason: "consecutive" });
    loop.noteHumanMessage(AI_CHAT);
    expect(agent(KEN_2)).toEqual({ ok: true });
    loop.noteHumanMessage(AI_CHAT);
    expect(agent(KEN_2)).toMatchObject({ ok: false, reason: "pair" });
  });
});
