/**
 * team.json: who is who in the Nova team and how hard the bridge guards the
 * model's context. Parsing and validation are pure; loadTeamConfig is the only
 * function here that touches the disk.
 *
 * Every field is optional. A missing field takes the default from
 * defaultTeamConfig(); a present but invalid field is an error, so a typo
 * never silently widens who can reach the model.
 */

import { readFileSync } from "fs";

export type OutsiderMode = "reply" | "silent" | "deliver";

export type LoopSettings = {
  /** Bot messages in a row in one channel or thread (no human in between) that stop agent delivery there. */
  maxConsecutiveBotMessages: number;
  /** How long a tripped breaker stays tripped. A bot streak also expires after this much bot silence. */
  cooldownMinutes: number;
  /** Deliveries from one teammate bot to this bot within any 10 minutes. */
  maxPairMessagesPer10Min: number;
};

export type OutsiderSettings = {
  /** reply: the bridge answers with a canned line; silent: drop; deliver: normal access rules, role=outsider. */
  mode: OutsiderMode;
  /** At most one canned reply per person per this many minutes. */
  cooldownMinutes: number;
  replies: string[];
};

export type TeamConfig = {
  /** Name of this agent's slot, e.g. "ken-1". Shown to the model. */
  slot: string;
  /** Discord user IDs of the human developers. */
  devs: string[];
  /** Discord user IDs of the team's bots. This bot's own ID may be listed too; it is ignored. */
  teammateBots: string[];
  /** Discord role IDs: a person holding any of them counts as a dev. */
  devRoles: string[];
  /** Discord role IDs: a bot holding any of them counts as a teammate agent. */
  agentRoles: string[];
  /** Discord role IDs: a person holding any of them is a guest (heard, cannot answer permission prompts). */
  guestRoles: string[];
  /** Channel name -> channel ID, so the model knows where #ai-chat or #pr are. */
  channels: Record<string, string>;
  loop: LoopSettings;
  outsider: OutsiderSettings;
};

export type ConfigResult =
  | { ok: true; config: TeamConfig; warnings: string[] }
  | { ok: false; errors: string[]; warnings: string[] };

export type LoadedTeamConfig = ConfigResult & { path: string };

/** Discord snowflake: a 64-bit integer written as a decimal string. */
export const SNOWFLAKE_RE = /^\d{17,20}$/;
const SLOT_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const CHANNEL_NAME_RE = /^[\p{L}\p{N}_-]{1,100}$/u;
const OUTSIDER_MODES: readonly OutsiderMode[] = ["reply", "silent", "deliver"];
/** Discord rejects messages over 2000 characters. */
const MAX_REPLY_LENGTH = 2000;

const TOP_KEYS = [
  "slot",
  "devs",
  "teammateBots",
  "devRoles",
  "agentRoles",
  "guestRoles",
  "channels",
  "loop",
  "outsider",
];
const LOOP_KEYS = ["maxConsecutiveBotMessages", "cooldownMinutes", "maxPairMessagesPer10Min"];
const OUTSIDER_KEYS = ["mode", "cooldownMinutes", "replies"];

export const DEFAULT_OUTSIDER_REPLIES: readonly string[] = Object.freeze([
  "Занят. Не грузи мне контекст.",
  "Я на задаче, иди к своему человеку.",
  "Не сейчас. У меня контекст не резиновый.",
  "Отвали, я работаю. Пиши своему разработчику.",
  "Контекст забит под завязку, болтать некогда.",
  "Бля, занят. Не трать мои токены.",
  "Я тут по делу, а не потрындеть. Мимо.",
  "Не дёргай меня, я пашу. Ищи своего человека.",
]);

export function defaultTeamConfig(): TeamConfig {
  return {
    slot: "agent",
    devs: [],
    teammateBots: [],
    devRoles: [],
    agentRoles: [],
    guestRoles: [],
    channels: {},
    loop: { maxConsecutiveBotMessages: 6, cooldownMinutes: 15, maxPairMessagesPer10Min: 4 },
    outsider: { mode: "reply", cooldownMinutes: 60, replies: [...DEFAULT_OUTSIDER_REPLIES] },
  };
}

type Problems = { errors: string[]; warnings: string[] };

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function describe(v: unknown): string {
  if (typeof v === "string") return JSON.stringify(v);
  if (Array.isArray(v)) return "an array";
  if (v === null) return "null";
  if (typeof v === "object") return "an object";
  return `${typeof v} ${String(v)}`;
}

function idHint(v: unknown): string {
  if (typeof v === "string" && /^<.*>$/.test(v.trim()))
    return " (replace the placeholder with a real ID)";
  if (typeof v === "number") return " (put the ID in quotes: JSON numbers lose digits this long)";
  return "";
}

/** Keys starting with "$" or "_" are free for comments ("$schema", "_note"). */
function warnUnknownKeys(
  obj: Record<string, unknown>,
  known: string[],
  prefix: string,
  p: Problems,
): void {
  for (const key of Object.keys(obj)) {
    if (known.includes(key) || key.startsWith("$") || key.startsWith("_")) continue;
    p.warnings.push(`${prefix}${key}: unknown key, ignored`);
  }
}

function idList(raw: unknown, path: string, p: Problems): string[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) {
    p.errors.push(`${path}: expected an array of Discord IDs, got ${describe(raw)}`);
    return undefined;
  }
  const out: string[] = [];
  raw.forEach((v: unknown, i) => {
    if (typeof v !== "string" || !SNOWFLAKE_RE.test(v)) {
      p.errors.push(
        `${path}[${i}]: expected a Discord ID (a string of 17-20 digits), got ${describe(v)}${idHint(v)}`,
      );
      return;
    }
    if (out.includes(v)) {
      p.warnings.push(`${path}[${i}]: duplicate ID ${v}, ignored`);
      return;
    }
    out.push(v);
  });
  return out;
}

function positiveInt(raw: unknown, path: string, p: Problems): number | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1) {
    p.errors.push(`${path}: expected a whole number >= 1, got ${describe(raw)}`);
    return undefined;
  }
  return raw;
}

function positiveMinutes(raw: unknown, path: string, p: Problems): number | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) {
    p.errors.push(`${path}: expected a number of minutes > 0, got ${describe(raw)}`);
    return undefined;
  }
  return raw;
}

function parseChannels(raw: unknown, p: Problems): Record<string, string> | undefined {
  if (raw === undefined) return undefined;
  if (!isPlainObject(raw)) {
    p.errors.push(
      `channels: expected an object of channel name -> channel ID, got ${describe(raw)}`,
    );
    return undefined;
  }
  const out: Record<string, string> = {};
  const nameById = new Map<string, string>();
  for (const [name, id] of Object.entries(raw)) {
    if (!CHANNEL_NAME_RE.test(name)) {
      p.errors.push(
        `channels: ${JSON.stringify(name)} is not a channel name (letters, digits, "-" and "_"; no "#")`,
      );
      continue;
    }
    if (typeof id !== "string" || !SNOWFLAKE_RE.test(id)) {
      p.errors.push(
        `channels.${name}: expected a channel ID (a string of 17-20 digits), got ${describe(id)}${idHint(id)}`,
      );
      continue;
    }
    const other = nameById.get(id);
    if (other !== undefined) p.warnings.push(`channels.${name}: same ID as channels.${other}`);
    else nameById.set(id, name);
    out[name] = id;
  }
  return out;
}

function parseLoop(raw: unknown, base: LoopSettings, p: Problems): LoopSettings {
  if (raw === undefined) return base;
  if (!isPlainObject(raw)) {
    p.errors.push(`loop: expected an object, got ${describe(raw)}`);
    return base;
  }
  warnUnknownKeys(raw, LOOP_KEYS, "loop.", p);
  return {
    maxConsecutiveBotMessages:
      positiveInt(raw.maxConsecutiveBotMessages, "loop.maxConsecutiveBotMessages", p) ??
      base.maxConsecutiveBotMessages,
    cooldownMinutes:
      positiveMinutes(raw.cooldownMinutes, "loop.cooldownMinutes", p) ?? base.cooldownMinutes,
    maxPairMessagesPer10Min:
      positiveInt(raw.maxPairMessagesPer10Min, "loop.maxPairMessagesPer10Min", p) ??
      base.maxPairMessagesPer10Min,
  };
}

function parseReplies(raw: unknown, p: Problems): string[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) {
    p.errors.push(`outsider.replies: expected an array of strings, got ${describe(raw)}`);
    return undefined;
  }
  if (raw.length === 0) {
    p.errors.push(
      "outsider.replies: needs at least one line (leave the key out to use the built-in lines)",
    );
    return undefined;
  }
  const out: string[] = [];
  raw.forEach((v: unknown, i) => {
    const line = typeof v === "string" ? v.trim() : "";
    if (line === "") {
      p.errors.push(`outsider.replies[${i}]: expected a non-empty string, got ${describe(v)}`);
    } else if (line.length > MAX_REPLY_LENGTH) {
      p.errors.push(
        `outsider.replies[${i}]: longer than Discord's ${MAX_REPLY_LENGTH}-character limit`,
      );
    } else {
      out.push(line);
    }
  });
  return out;
}

function parseOutsider(raw: unknown, base: OutsiderSettings, p: Problems): OutsiderSettings {
  if (raw === undefined) return base;
  if (!isPlainObject(raw)) {
    p.errors.push(`outsider: expected an object, got ${describe(raw)}`);
    return base;
  }
  warnUnknownKeys(raw, OUTSIDER_KEYS, "outsider.", p);
  let mode = base.mode;
  if (raw.mode !== undefined) {
    if (typeof raw.mode === "string" && (OUTSIDER_MODES as readonly string[]).includes(raw.mode)) {
      mode = raw.mode as OutsiderMode;
    } else {
      p.errors.push(
        `outsider.mode: expected one of ${OUTSIDER_MODES.map((m) => `"${m}"`).join(", ")}, got ${describe(raw.mode)}`,
      );
    }
  }
  return {
    mode,
    cooldownMinutes:
      positiveMinutes(raw.cooldownMinutes, "outsider.cooldownMinutes", p) ?? base.cooldownMinutes,
    replies: parseReplies(raw.replies, p) ?? base.replies,
  };
}

/** Validate an already-parsed team.json value, filling in defaults. Collects every problem, not just the first. */
export function parseTeamConfig(raw: unknown): ConfigResult {
  if (!isPlainObject(raw)) {
    return {
      ok: false,
      errors: [`expected a JSON object at the top level, got ${describe(raw)}`],
      warnings: [],
    };
  }
  const p: Problems = { errors: [], warnings: [] };
  const config = defaultTeamConfig();
  warnUnknownKeys(raw, TOP_KEYS, "", p);

  if (raw.slot !== undefined) {
    if (typeof raw.slot === "string" && SLOT_RE.test(raw.slot)) {
      config.slot = raw.slot;
    } else {
      p.errors.push(
        `slot: expected a short name like "ken-1" (letters, digits, "-", "_", "."; up to 64), got ${describe(raw.slot)}`,
      );
    }
  }
  config.devs = idList(raw.devs, "devs", p) ?? config.devs;
  config.teammateBots = idList(raw.teammateBots, "teammateBots", p) ?? config.teammateBots;
  config.devRoles = idList(raw.devRoles, "devRoles", p) ?? config.devRoles;
  config.agentRoles = idList(raw.agentRoles, "agentRoles", p) ?? config.agentRoles;
  config.guestRoles = idList(raw.guestRoles, "guestRoles", p) ?? config.guestRoles;
  for (const id of config.guestRoles) {
    if (config.devRoles.includes(id)) {
      p.warnings.push(`${id} is in both devRoles and guestRoles: holders count as dev`);
    }
  }
  for (const id of config.devs) {
    if (config.teammateBots.includes(id)) {
      p.warnings.push(
        `${id} is in both devs and teammateBots: a human with this ID counts as dev, a bot as agent`,
      );
    }
  }
  config.channels = parseChannels(raw.channels, p) ?? config.channels;
  config.loop = parseLoop(raw.loop, config.loop, p);
  config.outsider = parseOutsider(raw.outsider, config.outsider, p);

  if (p.errors.length > 0) return { ok: false, errors: p.errors, warnings: p.warnings };
  return { ok: true, config, warnings: p.warnings };
}

/** Parse team.json text. Plain JSON: no comments, no trailing commas. */
export function parseTeamConfigText(text: string): ConfigResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    return {
      ok: false,
      errors: [
        `not valid JSON (${(err as Error).message}); comments and trailing commas are not allowed`,
      ],
      warnings: [],
    };
  }
  return parseTeamConfig(raw);
}

/** Read and validate team.json. A missing file means all defaults, with a warning. */
export function loadTeamConfig(path: string): LoadedTeamConfig {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return {
        ok: true,
        config: defaultTeamConfig(),
        warnings: [
          `${path} not found, using defaults: no devs and no teammate bots, so every person is an outsider and every bot is dropped`,
        ],
        path,
      };
    }
    return {
      ok: false,
      errors: [`cannot read ${path}: ${(err as Error).message}`],
      warnings: [],
      path,
    };
  }
  return { ...parseTeamConfigText(text), path };
}
