import { describe, expect, test } from "bun:test";
import { botIdFromToken, senderRole } from "../src/roles.ts";

const KEN = "184695080709324800";
const KEN_1_BOT = "1574335746075005019";
const TYOMA_BOT = "1574336208434237521";
const team = { devs: [KEN], teammateBots: [KEN_1_BOT, TYOMA_BOT] };

const DEV_ROLE = "1574338843925282826";
const AGENT_ROLE = "1574339214462427146";
const GUEST_ROLE = "1574340065004363847";
const byRoles = {
  devs: [],
  teammateBots: [],
  devRoles: [DEV_ROLE],
  agentRoles: [AGENT_ROLE],
  guestRoles: [GUEST_ROLE],
};
const STRANGER = "221773638772129792";

describe("senderRole by Discord roles", () => {
  test("a human with a dev role is a dev", () => {
    expect(senderRole({ id: STRANGER, bot: false, roleIds: [DEV_ROLE] }, byRoles)).toBe("guest");
  });
  test("a human with a guest role is a guest", () => {
    expect(senderRole({ id: STRANGER, bot: false, roleIds: [GUEST_ROLE] }, byRoles)).toBe("guest");
  });
  test("dev wins over guest", () => {
    expect(senderRole({ id: STRANGER, bot: false, roleIds: [GUEST_ROLE, DEV_ROLE] }, byRoles)).toBe(
      "dev",
    );
  });
  test("a bot with an agent role is an agent", () => {
    expect(
      senderRole({ id: "999999999999999999", bot: true, roleIds: [AGENT_ROLE] }, byRoles),
    ).toBe("agent");
  });
  test("a human with only the agent role is still a person", () => {
    expect(senderRole({ id: STRANGER, bot: false, roleIds: [AGENT_ROLE] }, byRoles)).toBe(
      "outsider",
    );
  });
  test("a bot with a dev or guest role has no role", () => {
    expect(
      senderRole({ id: "999999999999999999", bot: true, roleIds: [DEV_ROLE, GUEST_ROLE] }, byRoles),
    ).toBeNull();
  });
  test("no roles (DM) falls back to the ID lists", () => {
    expect(senderRole({ id: STRANGER, bot: false }, byRoles)).toBe("outsider");
  });
});

describe("senderRole", () => {
  test("a human in devs is a dev", () => {
    expect(senderRole({ id: KEN, bot: false }, team)).toBe("dev");
  });

  test("a bot in teammateBots is an agent", () => {
    expect(senderRole({ id: TYOMA_BOT, bot: true }, team)).toBe("agent");
  });

  test("any other human is an outsider", () => {
    expect(senderRole({ id: "221773638772129792", bot: false }, team)).toBe("outsider");
  });

  test("a bot outside the team has no role", () => {
    expect(senderRole({ id: "999999999999999999", bot: true }, team)).toBeNull();
  });

  test("the bot flag wins over the lists", () => {
    // A human account whose ID was put in teammateBots by mistake is still a person.
    expect(senderRole({ id: KEN_1_BOT, bot: false }, team)).toBe("outsider");
    // A bot can't become a dev by being listed in devs.
    expect(senderRole({ id: KEN, bot: true }, team)).toBeNull();
  });

  test("with empty lists every human is an outsider and every bot is dropped", () => {
    const empty = { devs: [], teammateBots: [] };
    expect(senderRole({ id: KEN, bot: false }, empty)).toBe("outsider");
    expect(senderRole({ id: KEN_1_BOT, bot: true }, empty)).toBeNull();
  });
});

describe("botIdFromToken", () => {
  // Synthetic token in the Discord shape: base64(user id) . timestamp . hmac.
  const fake = (head: string) => `${head}.GxYz12.not-a-real-signature`;

  test("decodes the user ID from the first segment", () => {
    const head = Buffer.from(KEN_1_BOT).toString("base64");
    expect(botIdFromToken(fake(head))).toBe(KEN_1_BOT);
  });

  test("works without base64 padding", () => {
    const head = Buffer.from(TYOMA_BOT).toString("base64").replace(/=+$/, "");
    expect(botIdFromToken(fake(head))).toBe(TYOMA_BOT);
  });

  test("returns undefined when the first segment is not an ID", () => {
    expect(botIdFromToken("")).toBeUndefined();
    expect(botIdFromToken(".abc.def")).toBeUndefined();
    expect(botIdFromToken(fake(Buffer.from("hello").toString("base64")))).toBeUndefined();
  });
});
