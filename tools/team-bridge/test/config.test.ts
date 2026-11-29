import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import {
  DEFAULT_OUTSIDER_REPLIES,
  defaultTeamConfig,
  loadTeamConfig,
  parseTeamConfig,
  parseTeamConfigText,
  type ConfigResult,
  type TeamConfig,
} from "../src/config.ts";

const KEN = "184695080709324800";
const TYOMA = "221773638772129792";
const BOTS = [
  "1574335746075005019",
  "1574335953328144426",
  "1574336108593025054",
  "1574336208434237521",
];
const AI_CHAT = "1574337673290842122";
const PR = "1574337696405389364";

function ok(result: ConfigResult): { config: TeamConfig; warnings: string[] } {
  if (!result.ok)
    throw new Error(`expected a valid config, got errors:\n${result.errors.join("\n")}`);
  return result;
}

function errors(result: ConfigResult): string[] {
  if (result.ok) throw new Error("expected errors, got a valid config");
  return result.errors;
}

describe("parseTeamConfig", () => {
  test("role ID lists are parsed and validated", () => {
    const { config } = ok(
      parseTeamConfig({
        devRoles: ["1574338843925282826"],
        agentRoles: ["1574339214462427146", "1574337644513591316"],
        guestRoles: ["1574340065004363847"],
      }),
    );
    expect(config.devRoles).toEqual(["1574338843925282826"]);
    expect(config.agentRoles).toEqual(["1574339214462427146", "1574337644513591316"]);
    expect(config.guestRoles).toEqual(["1574340065004363847"]);
    expect(errors(parseTeamConfig({ guestRoles: ["Guest"] })).length).toBe(1);
  });

  test("a role in both devRoles and guestRoles warns", () => {
    const { warnings } = ok(
      parseTeamConfig({ devRoles: ["1574338843925282826"], guestRoles: ["1574338843925282826"] }),
    );
    expect(warnings.some((w) => w.includes("both devRoles and guestRoles"))).toBe(true);
  });

  test("an empty object gives the documented defaults", () => {
    const { config, warnings } = ok(parseTeamConfig({}));
    expect(config).toEqual({
      slot: "agent",
      devs: [],
      teammateBots: [],
      devRoles: [],
      agentRoles: [],
      guestRoles: [],
      channels: {},
      loop: { maxConsecutiveBotMessages: 6, cooldownMinutes: 15, maxPairMessagesPer10Min: 4 },
      outsider: { mode: "reply", cooldownMinutes: 60, replies: [...DEFAULT_OUTSIDER_REPLIES] },
    });
    expect(warnings).toEqual([]);
  });

  test("a full config is taken as written", () => {
    const { config, warnings } = ok(
      parseTeamConfig({
        slot: "ken-1",
        devs: [KEN, TYOMA],
        teammateBots: BOTS,
        channels: { "ai-chat": AI_CHAT, pr: PR },
        loop: { maxConsecutiveBotMessages: 8, cooldownMinutes: 5, maxPairMessagesPer10Min: 2 },
        outsider: { mode: "silent", cooldownMinutes: 30, replies: ["Занят."] },
      }),
    );
    expect(config.slot).toBe("ken-1");
    expect(config.devs).toEqual([KEN, TYOMA]);
    expect(config.teammateBots).toEqual(BOTS);
    expect(config.channels).toEqual({ "ai-chat": AI_CHAT, pr: PR });
    expect(config.loop).toEqual({
      maxConsecutiveBotMessages: 8,
      cooldownMinutes: 5,
      maxPairMessagesPer10Min: 2,
    });
    expect(config.outsider).toEqual({ mode: "silent", cooldownMinutes: 30, replies: ["Занят."] });
    expect(warnings).toEqual([]);
  });

  test("partial loop and outsider objects keep the defaults for missing fields", () => {
    const { config } = ok(
      parseTeamConfig({ loop: { cooldownMinutes: 0.5 }, outsider: { mode: "deliver" } }),
    );
    expect(config.loop).toEqual({
      maxConsecutiveBotMessages: 6,
      cooldownMinutes: 0.5,
      maxPairMessagesPer10Min: 4,
    });
    expect(config.outsider.mode).toBe("deliver");
    expect(config.outsider.cooldownMinutes).toBe(60);
    expect(config.outsider.replies).toEqual([...DEFAULT_OUTSIDER_REPLIES]);
  });

  test("a placeholder left in devs is an error that says to replace it", () => {
    const errs = errors(parseTeamConfig({ devs: ["<KEN_DISCORD_ID>", TYOMA] }));
    expect(errs).toHaveLength(1);
    expect(errs[0]).toContain("devs[0]");
    expect(errs[0]).toContain("replace the placeholder");
  });

  test("an ID written as a JSON number is an error that says to quote it", () => {
    const errs = errors(parseTeamConfig({ teammateBots: [1574335746075005019] }));
    expect(errs[0]).toContain("teammateBots[0]");
    expect(errs[0]).toContain("quotes");
  });

  test("every problem is reported at once", () => {
    const errs = errors(
      parseTeamConfig({
        slot: "ken 1",
        devs: "ken",
        teammateBots: ["bot"],
        channels: { "#ai-chat": AI_CHAT, pr: 42 },
        loop: { maxConsecutiveBotMessages: 0, cooldownMinutes: -1, maxPairMessagesPer10Min: 2.5 },
        outsider: { mode: "shout", cooldownMinutes: "soon", replies: [] },
      }),
    );
    expect(errs).toHaveLength(11);
    const joined = errs.join("\n");
    for (const path of [
      "slot",
      "devs",
      "teammateBots[0]",
      '"#ai-chat"',
      "channels.pr",
      "loop.maxConsecutiveBotMessages",
      "loop.cooldownMinutes",
      "loop.maxPairMessagesPer10Min",
      "outsider.mode",
      "outsider.cooldownMinutes",
      "outsider.replies",
    ]) {
      expect(joined).toContain(path);
    }
  });

  test("a non-object root is rejected", () => {
    expect(errors(parseTeamConfig([]))[0]).toContain("JSON object");
    expect(errors(parseTeamConfig(null))[0]).toContain("null");
    expect(errors(parseTeamConfig("ken-1"))[0]).toContain('"ken-1"');
  });

  test("loop and outsider must be objects", () => {
    const errs = errors(parseTeamConfig({ loop: 6, outsider: ["reply"] }));
    expect(errs).toEqual([
      expect.stringContaining("loop: expected an object"),
      expect.stringContaining("outsider: expected an object"),
    ]);
  });

  test("channels must be an object", () => {
    expect(errors(parseTeamConfig({ channels: [AI_CHAT] }))[0]).toContain(
      "channels: expected an object",
    );
  });

  test("outsider replies are trimmed; blank, non-string and oversized lines are errors", () => {
    const { config } = ok(parseTeamConfig({ outsider: { replies: ["  Занят.  ", "Мимо."] } }));
    expect(config.outsider.replies).toEqual(["Занят.", "Мимо."]);

    const errs = errors(
      parseTeamConfig({ outsider: { replies: ["ok", "   ", 7, "x".repeat(2001)] } }),
    );
    expect(errs).toEqual([
      expect.stringContaining("outsider.replies[1]"),
      expect.stringContaining("outsider.replies[2]"),
      expect.stringContaining("outsider.replies[3]"),
    ]);
    expect(errors(parseTeamConfig({ outsider: { replies: "Занят." } }))[0]).toContain(
      "array of strings",
    );
  });

  test("unknown keys only warn; keys starting with $ or _ are free for notes", () => {
    const { warnings } = ok(
      parseTeamConfig({
        $schema: "x",
        _note: "ken-1 runs on the office mac",
        slots: "typo",
        loop: { maxConsecutive: 3 },
        outsider: { replys: [] },
      }),
    );
    expect(warnings).toEqual([
      "slots: unknown key, ignored",
      "loop.maxConsecutive: unknown key, ignored",
      "outsider.replys: unknown key, ignored",
    ]);
  });

  test("duplicate IDs are dropped with a warning", () => {
    const { config, warnings } = ok(parseTeamConfig({ devs: [KEN, KEN, TYOMA] }));
    expect(config.devs).toEqual([KEN, TYOMA]);
    expect(warnings).toEqual([`devs[1]: duplicate ID ${KEN}, ignored`]);
  });

  test("an ID listed as both dev and teammate bot warns", () => {
    const { warnings } = ok(parseTeamConfig({ devs: [KEN], teammateBots: [KEN] }));
    expect(warnings[0]).toContain("both devs and teammateBots");
  });

  test("two channel names with the same ID warn", () => {
    const { config, warnings } = ok(
      parseTeamConfig({ channels: { "ai-chat": AI_CHAT, chat: AI_CHAT } }),
    );
    expect(config.channels).toEqual({ "ai-chat": AI_CHAT, chat: AI_CHAT });
    expect(warnings).toEqual(["channels.chat: same ID as channels.ai-chat"]);
  });

  test("slot names: short, no spaces", () => {
    expect(ok(parseTeamConfig({ slot: "tyoma" })).config.slot).toBe("tyoma");
    expect(ok(parseTeamConfig({ slot: "ken_2.mac" })).config.slot).toBe("ken_2.mac");
    expect(errors(parseTeamConfig({ slot: "" }))[0]).toContain("slot");
    expect(errors(parseTeamConfig({ slot: "x".repeat(65) }))[0]).toContain("slot");
    expect(errors(parseTeamConfig({ slot: 3 }))[0]).toContain("number 3");
  });
});

describe("parseTeamConfigText", () => {
  test("invalid JSON says that comments are not allowed", () => {
    const errs = errors(parseTeamConfigText('{ "slot": "ken-1", // mine\n }'));
    expect(errs[0]).toContain("not valid JSON");
    expect(errs[0]).toContain("comments");
  });

  test("valid JSON text is validated", () => {
    expect(ok(parseTeamConfigText(`{"slot":"ken-2","devs":["${KEN}"]}`)).config.devs).toEqual([
      KEN,
    ]);
  });
});

describe("loadTeamConfig", () => {
  const dir = mkdtempSync(join(tmpdir(), "zofu-team-config-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  test("a missing file means defaults plus a warning", () => {
    const path = join(dir, "absent.json");
    const loaded = loadTeamConfig(path);
    expect(loaded.ok).toBe(true);
    expect(loaded.path).toBe(path);
    expect(ok(loaded).config).toEqual(defaultTeamConfig());
    expect(loaded.warnings[0]).toContain("not found");
  });

  test("a file on disk is read and validated", () => {
    const path = join(dir, "team.json");
    writeFileSync(
      path,
      JSON.stringify({ slot: "tyoma", devs: [TYOMA], outsider: { mode: "shout" } }),
    );
    const loaded = loadTeamConfig(path);
    expect(errors(loaded)).toEqual([expect.stringContaining("outsider.mode")]);
    expect(loaded.path).toBe(path);
  });

  test("an unreadable path is an error, not defaults", () => {
    expect(errors(loadTeamConfig(dir))[0]).toContain("cannot read");
  });
});

describe("defaults", () => {
  test("the built-in outsider lines are 5-8 short, non-empty strings", () => {
    expect(DEFAULT_OUTSIDER_REPLIES.length).toBeGreaterThanOrEqual(5);
    expect(DEFAULT_OUTSIDER_REPLIES.length).toBeLessThanOrEqual(8);
    for (const line of DEFAULT_OUTSIDER_REPLIES) {
      expect(line.trim()).toBe(line);
      expect(line.length).toBeGreaterThan(0);
      expect(line.length).toBeLessThan(200);
    }
  });

  test("defaultTeamConfig returns a fresh copy every time", () => {
    const a = defaultTeamConfig();
    a.devs.push(KEN);
    a.outsider.replies.push("x");
    a.loop.maxConsecutiveBotMessages = 1;
    expect(defaultTeamConfig().devs).toEqual([]);
    expect(defaultTeamConfig().outsider.replies).toEqual([...DEFAULT_OUTSIDER_REPLIES]);
    expect(defaultTeamConfig().loop.maxConsecutiveBotMessages).toBe(6);
  });
});
