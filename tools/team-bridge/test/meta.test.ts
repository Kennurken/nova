import { describe, expect, test } from "bun:test";
import { defaultAccess, pruneExpired, type Access } from "../src/access.ts";
import { buildMeta, channelLabel, META_KEY_RE } from "../src/meta.ts";

const AI_CHAT = "1574337673290842122";
const THREAD = "1574400000000000001";
const team = { channels: { "ai-chat": AI_CHAT, pr: "1574337696405389364" } };

const base = {
  chatId: AI_CHAT,
  messageId: "700000000000000001",
  user: "ken",
  userId: "184695080709324800",
  ts: "2026-11-25T10:00:00.000Z",
};

describe("buildMeta", () => {
  test("always has the upstream fields plus role", () => {
    expect(buildMeta({ ...base, role: "dev" })).toEqual({
      chat_id: AI_CHAT,
      message_id: "700000000000000001",
      user: "ken",
      user_id: "184695080709324800",
      ts: "2026-11-25T10:00:00.000Z",
      role: "dev",
    });
  });

  test("adds channel, thread, attachments and service-event fields when present", () => {
    const meta = buildMeta({
      ...base,
      chatId: THREAD,
      role: "agent",
      channel: "ai-chat",
      threadId: THREAD,
      attachments: ["log.txt (text/plain, 2KB)", "shot.png (image/png, 80KB)"],
      event: "loop_breaker",
      reason: "consecutive",
    });
    expect(meta).toMatchObject({
      chat_id: THREAD,
      role: "agent",
      channel: "ai-chat",
      thread_id: THREAD,
      attachment_count: "2",
      attachments: "log.txt (text/plain, 2KB); shot.png (image/png, 80KB)",
      event: "loop_breaker",
      reason: "consecutive",
    });
  });

  test("leaves out empty optional fields", () => {
    const meta = buildMeta({
      ...base,
      role: "outsider",
      channel: "",
      threadId: undefined,
      attachments: [],
    });
    expect(Object.keys(meta).sort()).toEqual([
      "chat_id",
      "message_id",
      "role",
      "ts",
      "user",
      "user_id",
    ]);
  });

  test("every key is letters, digits and underscores", () => {
    const meta = buildMeta({
      ...base,
      role: "agent",
      channel: "pr",
      threadId: THREAD,
      attachments: ["a"],
      event: "loop_breaker",
      reason: "pair",
    });
    for (const key of Object.keys(meta)) expect(key).toMatch(META_KEY_RE);
  });
});

describe("channelLabel", () => {
  test("prefers the team.json name, then the Discord name", () => {
    expect(channelLabel(team, AI_CHAT, "ai-chat-renamed")).toBe("ai-chat");
    expect(channelLabel(team, "999999999999999999", "blockers")).toBe("blockers");
  });

  test("is undefined when nothing is known", () => {
    expect(channelLabel(team, undefined)).toBeUndefined();
    expect(channelLabel(team, "999999999999999999", null)).toBeUndefined();
    expect(channelLabel(team, "999999999999999999", "")).toBeUndefined();
  });
});

describe("access helpers", () => {
  test("defaultAccess is pairing with empty lists", () => {
    expect(defaultAccess()).toEqual({
      dmPolicy: "pairing",
      allowFrom: [],
      groups: {},
      pending: {},
    });
  });

  test("pruneExpired removes expired codes and reports a change", () => {
    const a: Access = {
      ...defaultAccess(),
      pending: {
        old111: { senderId: "1", chatId: "2", createdAt: 0, expiresAt: 999, replies: 1 },
        new222: { senderId: "3", chatId: "4", createdAt: 0, expiresAt: 5000, replies: 1 },
      },
    };
    expect(pruneExpired(a, 1000)).toBe(true);
    expect(Object.keys(a.pending)).toEqual(["new222"]);
    expect(pruneExpired(a, 1000)).toBe(false);
  });
});
