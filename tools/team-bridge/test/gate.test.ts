import { describe, expect, test } from "bun:test";
import type { Access } from "../src/access.ts";
import { defaultTeamConfig, type TeamConfig } from "../src/config.ts";
import {
  createGate,
  matchesMentionPattern,
  mentionsUser,
  policyChannel,
  type MessageFacts,
} from "../src/gate.ts";

// This bridge runs the "AI · Ken 1" bot.
const ME = "1574335746075005019";
const KEN_2_BOT = "1574335953328144426";
const KEN_3_BOT = "1574336108593025054";
const TYOMA_BOT = "1574336208434237521";
const KEN = "184695080709324800";
const TYOMA = "221773638772129792";
const STRANGER = "300000000000000001";
const CI_BOT = "400000000000000001";

const AI_CHAT = "1574337673290842122"; // requireMention: true
const PR = "1574337696405389364"; // requireMention: false
const OFF_LIST = "500000000000000001"; // not in access.json groups
const THREAD = "1574400000000000001"; // thread under #ai-chat
const DM = "600000000000000001";

const MIN = 60_000;

function facts(over: Partial<MessageFacts> = {}): MessageFacts {
  return {
    messageId: "700000000000000001",
    authorId: KEN,
    authorIsBot: false,
    isSelf: false,
    isDM: false,
    channelId: AI_CHAT,
    content: "привет",
    mentionsMe: false,
    broadMention: false,
    repliesToMe: false,
    ...over,
  };
}

const own = (over: Partial<MessageFacts> = {}) =>
  facts({ authorId: ME, authorIsBot: true, isSelf: true, ...over });
const agent = (over: Partial<MessageFacts> = {}) =>
  facts({ authorId: KEN_2_BOT, authorIsBot: true, ...over });
const stranger = (over: Partial<MessageFacts> = {}) => facts({ authorId: STRANGER, ...over });

function access(over: Partial<Access> = {}): Access {
  return {
    dmPolicy: "allowlist",
    allowFrom: [KEN],
    groups: {
      [AI_CHAT]: { requireMention: true, allowFrom: [] },
      [PR]: { requireMention: false, allowFrom: [] },
    },
    pending: {},
    ...over,
  };
}

function setup(over: Partial<TeamConfig> = {}) {
  let now = 50_000_000;
  let codes = 0;
  const team: TeamConfig = {
    ...defaultTeamConfig(),
    slot: "ken-1",
    devs: [KEN, TYOMA],
    teammateBots: [ME, KEN_2_BOT, KEN_3_BOT, TYOMA_BOT],
    channels: { "ai-chat": AI_CHAT, pr: PR },
    ...over,
  };
  const gate = createGate({
    team,
    now: () => now,
    random: () => 0,
    pairingCode: () => `c0de0${++codes}`,
  });
  return {
    gate,
    team,
    decide: (f: MessageFacts, a: Access = access()) => gate.decide(f, a),
    advance(ms: number) {
      now += ms;
    },
    get now() {
      return now;
    },
  };
}

const withOutsider = (mode: TeamConfig["outsider"]["mode"]) => ({
  outsider: { ...defaultTeamConfig().outsider, mode, replies: ["Занят.", "Мимо."] },
});

describe("own and foreign bot messages", () => {
  test("own messages are dropped but counted toward the streak", () => {
    const { gate, decide } = setup();
    expect(decide(own())).toEqual({ action: "drop", reason: "self" });
    expect(decide(own({ channelId: DM, isDM: true }))).toEqual({ action: "drop", reason: "self" });
    expect(gate.loop.streak(AI_CHAT)).toBe(1);
    expect(gate.loop.streak(DM)).toBe(1);
  });

  test("own messages are recognised even though the bot is listed in teammateBots", () => {
    const { decide } = setup();
    expect(decide(own({ mentionsMe: true }))).toEqual({ action: "drop", reason: "self" });
  });

  test("bots outside the team are dropped and not counted", () => {
    const { gate, decide } = setup();
    expect(decide(facts({ authorId: CI_BOT, authorIsBot: true, mentionsMe: true }))).toEqual({
      action: "drop",
      reason: "foreign_bot",
    });
    expect(gate.loop.streak(AI_CHAT)).toBe(0);
  });
});

describe("agent messages", () => {
  test("a mention in an opted-in channel is delivered", () => {
    const { decide } = setup();
    expect(decide(agent({ mentionsMe: true }))).toEqual({ action: "deliver", role: "agent" });
  });

  test("a reply to this bot is delivered without a mention", () => {
    const { decide } = setup();
    expect(decide(agent({ repliesToMe: true }))).toEqual({ action: "deliver", role: "agent" });
  });

  test("without a mention or reply it is dropped, even where requireMention is false", () => {
    const { decide } = setup();
    expect(decide(agent({ channelId: AI_CHAT }))).toEqual({
      action: "drop",
      reason: "agent_not_addressed",
      role: "agent",
    });
    expect(decide(agent({ channelId: PR }))).toEqual({
      action: "drop",
      reason: "agent_not_addressed",
      role: "agent",
    });
  });

  test("@everyone, a role mention or a mention pattern does not address this bot", () => {
    const { decide } = setup();
    const a = access({ mentionPatterns: ["ken.?1"] });
    expect(
      decide(agent({ channelId: PR, broadMention: true, content: "@everyone ken1 смотри" }), a),
    ).toMatchObject({
      action: "drop",
      reason: "agent_not_addressed",
    });
  });

  test("the channel must be opted in via access.json groups", () => {
    const { decide } = setup();
    expect(decide(agent({ channelId: OFF_LIST, mentionsMe: true }))).toEqual({
      action: "drop",
      reason: "channel_not_enabled",
      role: "agent",
    });
  });

  test("a thread follows its parent channel", () => {
    const { decide } = setup();
    expect(decide(agent({ channelId: THREAD, parentId: AI_CHAT, mentionsMe: true }))).toEqual({
      action: "deliver",
      role: "agent",
    });
    expect(
      decide(agent({ channelId: THREAD, parentId: OFF_LIST, mentionsMe: true })),
    ).toMatchObject({
      action: "drop",
      reason: "channel_not_enabled",
    });
  });

  test("the channel's allowFrom limits people, not agents", () => {
    const { decide } = setup();
    const a = access({ groups: { [AI_CHAT]: { requireMention: true, allowFrom: [KEN] } } });
    expect(decide(agent({ mentionsMe: true }), a)).toEqual({ action: "deliver", role: "agent" });
  });

  test("agent DMs are dropped", () => {
    const { decide } = setup();
    expect(decide(agent({ channelId: DM, isDM: true, mentionsMe: true }))).toEqual({
      action: "drop",
      reason: "agent_dm",
      role: "agent",
    });
  });

  test("dmPolicy disabled drops agents too, but the streak still counts", () => {
    const { gate, decide } = setup();
    expect(decide(agent({ mentionsMe: true }), access({ dmPolicy: "disabled" }))).toEqual({
      action: "drop",
      reason: "disabled",
      role: "agent",
    });
    expect(gate.loop.streak(AI_CHAT)).toBe(1);
  });
});

describe("loop breaker in the gate", () => {
  test("trips on the streak limit, reacts once, then drops quietly until a human writes", () => {
    const { decide } = setup({
      loop: { maxConsecutiveBotMessages: 6, cooldownMinutes: 15, maxPairMessagesPer10Min: 100 },
    });
    // Ken 2 and this bot go back and forth: 3 deliveries, 2 own replies.
    for (let i = 0; i < 2; i++) {
      expect(decide(agent({ mentionsMe: true }))).toEqual({ action: "deliver", role: "agent" });
      decide(own());
    }
    expect(decide(agent({ mentionsMe: true }))).toEqual({ action: "deliver", role: "agent" });
    // Ken 2 follows up: the sixth bot message in a row.
    expect(decide(agent({ mentionsMe: true }))).toEqual({
      action: "loop_trip",
      role: "agent",
      reason: "consecutive",
      count: 6,
    });
    expect(decide(agent({ authorId: KEN_3_BOT, mentionsMe: true }))).toEqual({
      action: "drop",
      reason: "loop_blocked",
      role: "agent",
    });
    // A dev steps in: the channel is open again.
    expect(decide(facts({ mentionsMe: true }))).toEqual({ action: "deliver", role: "dev" });
    expect(decide(agent({ mentionsMe: true }))).toEqual({ action: "deliver", role: "agent" });
  });

  test("teammates talking among themselves fill the streak too", () => {
    const { decide } = setup();
    for (let i = 0; i < 5; i++) {
      const author = i % 2 === 0 ? KEN_3_BOT : TYOMA_BOT;
      expect(decide(agent({ authorId: author, channelId: PR }))).toMatchObject({
        reason: "agent_not_addressed",
      });
    }
    expect(decide(agent({ channelId: PR, mentionsMe: true }))).toMatchObject({
      action: "loop_trip",
      reason: "consecutive",
    });
  });

  test("an outsider's message also ends the streak (any human does)", () => {
    const { decide } = setup();
    for (let i = 0; i < 5; i++) decide(own());
    decide(stranger());
    expect(decide(agent({ mentionsMe: true }))).toEqual({ action: "deliver", role: "agent" });
  });

  test("the trip ends by itself after cooldownMinutes", () => {
    const { decide, advance } = setup();
    for (let i = 0; i < 5; i++) decide(own());
    expect(decide(agent({ mentionsMe: true }))).toMatchObject({ action: "loop_trip" });
    advance(15 * MIN);
    expect(decide(agent({ mentionsMe: true }))).toEqual({ action: "deliver", role: "agent" });
  });

  test("the pair limit trips once, then drops quietly", () => {
    const { decide } = setup({
      loop: { maxConsecutiveBotMessages: 100, cooldownMinutes: 15, maxPairMessagesPer10Min: 4 },
    });
    for (let i = 0; i < 4; i++)
      expect(decide(agent({ mentionsMe: true }))).toEqual({ action: "deliver", role: "agent" });
    expect(decide(agent({ mentionsMe: true }))).toEqual({
      action: "loop_trip",
      role: "agent",
      reason: "pair",
      count: 4,
    });
    expect(decide(agent({ mentionsMe: true }))).toEqual({
      action: "drop",
      reason: "pair_blocked",
      role: "agent",
    });
    // Another teammate still gets through.
    expect(decide(agent({ authorId: TYOMA_BOT, mentionsMe: true }))).toEqual({
      action: "deliver",
      role: "agent",
    });
  });

  test("a thread keeps its own streak", () => {
    const { decide } = setup();
    for (let i = 0; i < 6; i++) decide(own());
    expect(decide(agent({ channelId: THREAD, parentId: AI_CHAT, mentionsMe: true }))).toEqual({
      action: "deliver",
      role: "agent",
    });
  });
});

describe("outsiders, mode reply (default)", () => {
  test("a mention gets one canned line and never reaches the model", () => {
    const { decide } = setup(withOutsider("reply"));
    expect(decide(stranger({ mentionsMe: true }))).toEqual({
      action: "outsider_reply",
      role: "outsider",
      text: "Занят.",
    });
  });

  test("a reply to the bot or a DM counts as addressing it", () => {
    const { decide } = setup(withOutsider("reply"));
    expect(decide(stranger({ repliesToMe: true }))).toMatchObject({ action: "outsider_reply" });
    const other = "300000000000000002";
    expect(decide(facts({ authorId: other, channelId: DM, isDM: true }))).toMatchObject({
      action: "outsider_reply",
    });
  });

  test("works in any channel the bot can see, opted in or not, and in pairing mode DMs", () => {
    const { decide } = setup(withOutsider("reply"));
    expect(decide(stranger({ channelId: OFF_LIST, mentionsMe: true }))).toMatchObject({
      action: "outsider_reply",
    });
    const pairingAccess = access({ dmPolicy: "pairing" });
    const other = "300000000000000002";
    expect(
      decide(facts({ authorId: other, channelId: DM, isDM: true }), pairingAccess),
    ).toMatchObject({
      action: "outsider_reply",
    });
    expect(pairingAccess.pending).toEqual({});
  });

  test("one line per person per cooldown", () => {
    const { decide, advance } = setup(withOutsider("reply"));
    expect(decide(stranger({ mentionsMe: true }))).toMatchObject({ action: "outsider_reply" });
    expect(decide(stranger({ mentionsMe: true }))).toEqual({
      action: "drop",
      reason: "outsider_cooldown",
      role: "outsider",
    });
    advance(59 * MIN);
    expect(decide(stranger({ mentionsMe: true }))).toMatchObject({ reason: "outsider_cooldown" });
    advance(1 * MIN);
    expect(decide(stranger({ mentionsMe: true }))).toMatchObject({ action: "outsider_reply" });
  });

  test("messages not addressed to the bot are dropped, even where requireMention is false", () => {
    const { decide } = setup(withOutsider("reply"));
    expect(decide(stranger({ channelId: PR }))).toEqual({
      action: "drop",
      reason: "outsider_not_addressed",
      role: "outsider",
    });
    expect(decide(stranger({ broadMention: true }))).toMatchObject({
      reason: "outsider_not_addressed",
    });
  });

  test("a person on access.json allowFrom but not in team devs is still an outsider", () => {
    const { decide } = setup(withOutsider("reply"));
    const a = access({ allowFrom: [KEN, STRANGER] });
    expect(decide(stranger({ channelId: DM, isDM: true }), a)).toMatchObject({
      action: "outsider_reply",
    });
  });

  test("dmPolicy disabled means no canned replies either", () => {
    const { decide } = setup(withOutsider("reply"));
    expect(decide(stranger({ mentionsMe: true }), access({ dmPolicy: "disabled" }))).toEqual({
      action: "drop",
      reason: "disabled",
      role: "outsider",
    });
  });
});

describe("outsiders, mode silent", () => {
  test("addressed messages are dropped without a word", () => {
    const { decide } = setup(withOutsider("silent"));
    expect(decide(stranger({ mentionsMe: true }))).toEqual({
      action: "drop",
      reason: "outsider_silent",
      role: "outsider",
    });
    expect(decide(stranger({ channelId: DM, isDM: true }))).toMatchObject({
      reason: "outsider_silent",
    });
    expect(decide(stranger({ channelId: PR }))).toMatchObject({ reason: "outsider_not_addressed" });
  });
});

describe("outsiders, mode deliver", () => {
  test("the upstream rules apply and the message arrives with role=outsider", () => {
    const { decide } = setup(withOutsider("deliver"));
    expect(decide(stranger({ mentionsMe: true }))).toEqual({ action: "deliver", role: "outsider" });
    expect(decide(stranger({ channelId: PR }))).toEqual({ action: "deliver", role: "outsider" });
    expect(decide(stranger())).toEqual({
      action: "drop",
      reason: "not_mentioned",
      role: "outsider",
    });
    expect(decide(stranger({ channelId: OFF_LIST, mentionsMe: true }))).toMatchObject({
      reason: "channel_not_enabled",
    });
  });

  test("DMs follow dmPolicy", () => {
    const { decide } = setup(withOutsider("deliver"));
    const dm = stranger({ channelId: DM, isDM: true });
    expect(decide(dm)).toEqual({ action: "drop", reason: "dm_not_allowed", role: "outsider" });
    expect(decide(dm, access({ allowFrom: [STRANGER] }))).toEqual({
      action: "deliver",
      role: "outsider",
    });
    expect(decide(dm, access({ dmPolicy: "pairing" }))).toMatchObject({
      action: "pair",
      role: "outsider",
    });
  });

  test("an outsider cannot answer permission prompts", () => {
    const { decide } = setup(withOutsider("deliver"));
    const a = access({ allowFrom: [STRANGER] });
    expect(decide(stranger({ channelId: DM, isDM: true, content: "yes abcde" }), a)).toEqual({
      action: "deliver",
      role: "outsider",
    });
  });
});

describe("devs (upstream rules)", () => {
  test("DMs from the allowlist are delivered; others dropped under allowlist", () => {
    const { decide } = setup();
    expect(decide(facts({ channelId: DM, isDM: true }))).toEqual({
      action: "deliver",
      role: "dev",
    });
    expect(decide(facts({ authorId: TYOMA, channelId: DM, isDM: true }))).toEqual({
      action: "drop",
      reason: "dm_not_allowed",
      role: "dev",
    });
  });

  test("pairing: a code, one reminder, then silence; codes expire in an hour", () => {
    const t = setup();
    const a = access({ dmPolicy: "pairing" });
    const dm = facts({ authorId: TYOMA, channelId: DM, isDM: true });
    expect(t.decide(dm, a)).toEqual({
      action: "pair",
      role: "dev",
      code: "c0de01",
      isResend: false,
    });
    expect(a.pending.c0de01).toEqual({
      senderId: TYOMA,
      chatId: DM,
      createdAt: t.now,
      expiresAt: t.now + 60 * MIN,
      replies: 1,
    });
    expect(t.decide(dm, a)).toEqual({
      action: "pair",
      role: "dev",
      code: "c0de01",
      isResend: true,
    });
    expect(t.decide(dm, a)).toEqual({ action: "drop", reason: "pairing_reply_limit", role: "dev" });
  });

  test("pairing: at most three pending codes", () => {
    const { decide } = setup();
    const entry = { chatId: DM, createdAt: 0, expiresAt: Number.MAX_SAFE_INTEGER, replies: 1 };
    const a = access({
      dmPolicy: "pairing",
      pending: {
        aaaaaa: { senderId: "1", ...entry },
        bbbbbb: { senderId: "2", ...entry },
        cccccc: { senderId: "3", ...entry },
      },
    });
    expect(decide(facts({ authorId: TYOMA, channelId: DM, isDM: true }), a)).toEqual({
      action: "drop",
      reason: "pairing_full",
      role: "dev",
    });
  });

  test("channels must be opted in", () => {
    const { decide } = setup();
    expect(decide(facts({ channelId: OFF_LIST, mentionsMe: true }))).toEqual({
      action: "drop",
      reason: "channel_not_enabled",
      role: "dev",
    });
  });

  test("the channel's allowFrom limits who can trigger the bot", () => {
    const { decide } = setup();
    const a = access({ groups: { [AI_CHAT]: { requireMention: true, allowFrom: [KEN] } } });
    expect(decide(facts({ mentionsMe: true }), a)).toEqual({ action: "deliver", role: "dev" });
    expect(decide(facts({ authorId: TYOMA, mentionsMe: true }), a)).toEqual({
      action: "drop",
      reason: "not_in_channel_allowlist",
      role: "dev",
    });
  });

  test("requireMention: a mention, @everyone or role mention, a reply or a pattern all count", () => {
    const { decide } = setup();
    // JavaScript's \b only knows ASCII letters, so Cyrillic patterns spell out the boundary.
    const a = access({ mentionPatterns: ["[", "^кен[\\s,]"] });
    expect(decide(facts(), a)).toEqual({ action: "drop", reason: "not_mentioned", role: "dev" });
    expect(decide(facts({ mentionsMe: true }), a)).toEqual({ action: "deliver", role: "dev" });
    expect(decide(facts({ broadMention: true }), a)).toEqual({ action: "deliver", role: "dev" });
    expect(decide(facts({ repliesToMe: true }), a)).toEqual({ action: "deliver", role: "dev" });
    expect(decide(facts({ content: "Кен, глянь PR" }), a)).toEqual({
      action: "deliver",
      role: "dev",
    });
  });

  test("requireMention false delivers everything; a missing flag means true", () => {
    const { decide } = setup();
    expect(decide(facts({ channelId: PR }))).toEqual({ action: "deliver", role: "dev" });
    const a = access({ groups: { [AI_CHAT]: {} } });
    expect(decide(facts(), a)).toMatchObject({ reason: "not_mentioned" });
    expect(decide(facts({ mentionsMe: true }), a)).toEqual({ action: "deliver", role: "dev" });
  });

  test("threads inherit the parent channel policy", () => {
    const { decide } = setup();
    expect(decide(facts({ channelId: THREAD, parentId: PR }))).toEqual({
      action: "deliver",
      role: "dev",
    });
    expect(decide(facts({ channelId: THREAD, parentId: AI_CHAT }))).toMatchObject({
      reason: "not_mentioned",
    });
  });

  test("dmPolicy disabled drops devs too", () => {
    const { decide } = setup();
    expect(decide(facts({ channelId: DM, isDM: true }), access({ dmPolicy: "disabled" }))).toEqual({
      action: "drop",
      reason: "disabled",
      role: "dev",
    });
  });
});

describe("permission replies", () => {
  test('a dev on the DM allowlist answers with "yes/no <code>"', () => {
    const { decide } = setup();
    expect(decide(facts({ channelId: DM, isDM: true, content: "yes abcde" }))).toEqual({
      action: "permission",
      role: "dev",
      requestId: "abcde",
      behavior: "allow",
    });
    expect(decide(facts({ channelId: DM, isDM: true, content: " N  QWERT " }))).toEqual({
      action: "permission",
      role: "dev",
      requestId: "qwert",
      behavior: "deny",
    });
  });

  test("works in a channel too, once the channel rules let the message through", () => {
    const { decide } = setup();
    expect(decide(facts({ channelId: PR, content: "y abcde" }))).toMatchObject({
      action: "permission",
      behavior: "allow",
    });
  });

  test("a dev who is not on the DM allowlist just chats", () => {
    const { decide } = setup();
    expect(decide(facts({ authorId: TYOMA, channelId: PR, content: "yes abcde" }))).toEqual({
      action: "deliver",
      role: "dev",
    });
  });

  test("an agent cannot answer a permission prompt", () => {
    const { decide } = setup();
    expect(decide(agent({ channelId: PR, repliesToMe: true, content: "yes abcde" }))).toEqual({
      action: "deliver",
      role: "agent",
    });
  });

  test('extra words or an "l" in the code make it plain chat', () => {
    const { decide } = setup();
    expect(decide(facts({ channelId: DM, isDM: true, content: "yes abcde please" }))).toEqual({
      action: "deliver",
      role: "dev",
    });
    expect(decide(facts({ channelId: DM, isDM: true, content: "yes hello" }))).toEqual({
      action: "deliver",
      role: "dev",
    });
  });
});

describe("helpers", () => {
  test("mentionsUser finds <@id> and <@!id>, not role mentions or other users", () => {
    expect(mentionsUser(`<@${ME}> глянь`, ME)).toBe(true);
    expect(mentionsUser(`глянь <@!${ME}>`, ME)).toBe(true);
    expect(mentionsUser(`<@&${ME}>`, ME)).toBe(false);
    expect(mentionsUser(`<@${KEN_2_BOT}>`, ME)).toBe(false);
    expect(mentionsUser("ken-1, глянь", ME)).toBe(false);
  });

  test("matchesMentionPattern is case-insensitive and skips broken patterns", () => {
    expect(matchesMentionPattern("Hey Claude", ["^hey claude\\b"])).toBe(true);
    expect(matchesMentionPattern("hey", ["("])).toBe(false);
    expect(matchesMentionPattern("hey", undefined)).toBe(false);
  });

  test("policyChannel uses the parent for threads", () => {
    expect(policyChannel({ channelId: THREAD, parentId: AI_CHAT })).toBe(AI_CHAT);
    expect(policyChannel({ channelId: AI_CHAT })).toBe(AI_CHAT);
  });

  test("the default pairing code is 6 hex characters", () => {
    const gate = createGate({ team: { ...defaultTeamConfig(), devs: [TYOMA] } });
    const a = access({ dmPolicy: "pairing" });
    const d = gate.decide(facts({ authorId: TYOMA, channelId: DM, isDM: true }), a);
    expect(d.action).toBe("pair");
    if (d.action === "pair") expect(d.code).toMatch(/^[0-9a-f]{6}$/);
  });
});

describe("roles from Discord", () => {
  const GUEST_ROLE = "1574340065004363847";
  const AGENT_ROLE = "1574339214462427146";
  const roleTeam = { guestRoles: [GUEST_ROLE], agentRoles: [AGENT_ROLE] };

  test("a guest is heard in an opted-in channel when addressed", () => {
    const { decide } = setup(roleTeam);
    const d = decide(stranger({ authorRoleIds: [GUEST_ROLE], mentionsMe: true }));
    expect(d).toEqual({ action: "deliver", role: "guest" });
  });

  test("a guest follows requireMention like a dev", () => {
    const { decide } = setup(roleTeam);
    expect(decide(stranger({ authorRoleIds: [GUEST_ROLE] })).action).toBe("drop");
    expect(decide(stranger({ authorRoleIds: [GUEST_ROLE], channelId: PR }))).toEqual({
      action: "deliver",
      role: "guest",
    });
  });

  test("a guest cannot answer a permission prompt", () => {
    const { decide } = setup(roleTeam);
    const a = access({ allowFrom: [KEN, STRANGER] });
    const d = decide(
      stranger({ authorRoleIds: [GUEST_ROLE], isDM: true, channelId: DM, content: "yes abcde" }),
      a,
    );
    expect(d).toEqual({ action: "deliver", role: "guest" });
  });

  test("a bot holding an agent role is a teammate", () => {
    const { decide } = setup(roleTeam);
    const d = decide(
      facts({ authorId: CI_BOT, authorIsBot: true, authorRoleIds: [AGENT_ROLE], mentionsMe: true }),
    );
    expect(d).toEqual({ action: "deliver", role: "agent" });
  });
});
