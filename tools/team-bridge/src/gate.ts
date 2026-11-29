/**
 * The inbound gate: what happens to one Discord message. It works on facts
 * that server.ts collects, never on discord.js objects, and owns only the
 * loop-breaker and outsider-cooldown state.
 *
 * Order of checks:
 *  1. This bot's own message: counts toward the bot streak, dropped.
 *  2. A bot that is neither in teammateBots nor holds an agentRoles role: dropped.
 *  3. Role (dev, agent, guest, outsider; see roles.ts). Agent messages extend the streak of the
 *     channel or thread, human messages end it. dmPolicy "disabled" drops
 *     everything from here on.
 *  4. agent: only when it mentions this bot (<@id>) or replies to it, in a
 *     channel opted in via access.json groups, whatever requireMention says
 *     there. Then the loop breaker.
 *  5. outsider, when addressed (mention, reply, or any DM): mode "reply"
 *     answers with a canned line (once per cooldown per person) and keeps the
 *     message from the model; "silent" drops it; "deliver" applies the
 *     upstream rules below and delivers with role=outsider.
 *  6. dev and guest: the upstream rules. DMs by allowlist or pairing; channels
 *     opted in via groups, with the channel's allowFrom and requireMention.
 *     Only a dev on the DM allowlist can answer a permission prompt.
 */

import { randomBytes } from "crypto";
import type { Access } from "./access.ts";
import type { Clock, Random } from "./clock.ts";
import type { TeamConfig } from "./config.ts";
import { LoopBreaker, type LoopReason } from "./loop.ts";
import { OutsiderReplies } from "./outsider.ts";
import { senderRole, type Role } from "./roles.ts";

/** What server.ts knows about an inbound message. */
export type MessageFacts = {
  messageId: string;
  authorId: string;
  authorIsBot: boolean;
  /** The author's Discord role IDs in the guild (message.member.roles); empty in DMs. */
  authorRoleIds?: readonly string[];
  /** Written by this bot. */
  isSelf: boolean;
  isDM: boolean;
  /** Where the message was posted: the thread for thread messages, the DM channel for DMs. */
  channelId: string;
  /** The parent channel when channelId is a thread. */
  parentId?: string;
  content: string;
  /** A structured mention of this bot's user (<@id>), or a reply that pings it. */
  mentionsMe: boolean;
  /** discord.js mentions.has(): also @everyone/@here and roles the bot holds. Counts for people under the upstream rules only. */
  broadMention: boolean;
  /** A reply to one of this bot's messages. */
  repliesToMe: boolean;
};

/** A human sender: who goes through the upstream rules for people. */
export type PersonRole = "dev" | "guest" | "outsider";

export type DropReason =
  | "self"
  | "foreign_bot"
  | "disabled"
  | "agent_dm"
  | "agent_not_addressed"
  | "channel_not_enabled"
  | "loop_blocked"
  | "pair_blocked"
  | "outsider_not_addressed"
  | "outsider_silent"
  | "outsider_cooldown"
  | "dm_not_allowed"
  | "pairing_reply_limit"
  | "pairing_full"
  | "not_in_channel_allowlist"
  | "not_mentioned";

export type Decision =
  | { action: "drop"; reason: DropReason; role?: Role }
  | { action: "deliver"; role: Role }
  /** A dev on the DM allowlist answered a permission prompt ("yes abcde"). */
  | { action: "permission"; role: "dev"; requestId: string; behavior: "allow" | "deny" }
  /** Upstream DM pairing. access.pending was updated in place; the caller saves access.json. */
  | { action: "pair"; role: PersonRole; code: string; isResend: boolean }
  | { action: "outsider_reply"; role: "outsider"; text: string }
  /** The loop breaker stopped an agent message, first time this episode: react 🛑 and tell the model once. */
  | { action: "loop_trip"; role: "agent"; reason: LoopReason; count: number };

// Permission-reply spec from anthropics/claude-cli-internal
// src/services/mcp/channelPermissions.ts — inlined (no CC repo dep).
// 5 lowercase letters a-z minus 'l'. Case-insensitive for phone autocorrect.
// Strict: no bare yes/no (conversational), no prefix/suffix chatter.
export const PERMISSION_REPLY_RE = /^\s*(y|yes|n|no)\s+([a-km-z]{5})\s*$/i;

const PAIRING_TTL_MS = 60 * 60 * 1000;
const MAX_PENDING = 3;
const MAX_PAIRING_REPLIES = 2;

export type GateOptions = {
  team: TeamConfig;
  now?: Clock;
  random?: Random;
  /** A fresh pairing code; 6 hex characters by default. */
  pairingCode?: () => string;
};

export type Gate = {
  /** May update access.pending (see the "pair" decision). */
  decide(facts: MessageFacts, access: Access): Decision;
  readonly loop: LoopBreaker;
  readonly outsiders: OutsiderReplies;
};

/** `<@id>` or the legacy `<@!id>` form in message text. Role mentions (`<@&id>`) don't count. */
export function mentionsUser(content: string, userId: string): boolean {
  return content.includes(`<@${userId}>`) || content.includes(`<@!${userId}>`);
}

/** Case-insensitive match against access.json mentionPatterns. A broken pattern is skipped. */
export function matchesMentionPattern(
  content: string,
  patterns: readonly string[] | undefined,
): boolean {
  for (const pattern of patterns ?? []) {
    try {
      if (new RegExp(pattern, "i").test(content)) return true;
    } catch {}
  }
  return false;
}

/** The access.json groups key for a message: threads inherit their parent channel's opt-in. */
export function policyChannel(facts: Pick<MessageFacts, "channelId" | "parentId">): string {
  return facts.parentId ?? facts.channelId;
}

export function createGate(options: GateOptions): Gate {
  const { team } = options;
  const now = options.now ?? Date.now;
  const pairingCode = options.pairingCode ?? (() => randomBytes(3).toString("hex"));
  const loop = new LoopBreaker(team.loop, now);
  const outsiders = new OutsiderReplies(team.outsider, now, options.random ?? Math.random);

  function drop(reason: DropReason, role?: Role): Decision {
    return role === undefined ? { action: "drop", reason } : { action: "drop", reason, role };
  }

  function decide(f: MessageFacts, access: Access): Decision {
    // The streak key is the channel or thread the message is in.
    const key = f.channelId;
    if (f.isSelf) {
      loop.noteBotMessage(key);
      return drop("self");
    }
    const role = senderRole({ id: f.authorId, bot: f.authorIsBot, roleIds: f.authorRoleIds }, team);
    if (role === null) return drop("foreign_bot");
    if (role === "agent") loop.noteBotMessage(key);
    else loop.noteHumanMessage(key);

    if (access.dmPolicy === "disabled") return drop("disabled", role);

    switch (role) {
      case "agent":
        return agentDecision(f, access, key);
      case "outsider":
        return outsiderDecision(f, access);
      case "dev":
      case "guest":
        return upstreamDecision(f, access, role);
    }
  }

  function agentDecision(f: MessageFacts, access: Access, key: string): Decision {
    if (f.isDM) return drop("agent_dm", "agent");
    if (!f.mentionsMe && !f.repliesToMe) return drop("agent_not_addressed", "agent");
    if (!access.groups[policyChannel(f)]) return drop("channel_not_enabled", "agent");
    const verdict = loop.admit(key, f.authorId);
    if (verdict.ok) return { action: "deliver", role: "agent" };
    if (verdict.first)
      return { action: "loop_trip", role: "agent", reason: verdict.reason, count: verdict.count };
    return drop(verdict.reason === "pair" ? "pair_blocked" : "loop_blocked", "agent");
  }

  function outsiderDecision(f: MessageFacts, access: Access): Decision {
    const { mode } = team.outsider;
    if (mode === "deliver") return upstreamDecision(f, access, "outsider");
    if (!f.isDM && !f.mentionsMe && !f.repliesToMe)
      return drop("outsider_not_addressed", "outsider");
    if (mode === "silent") return drop("outsider_silent", "outsider");
    const text = outsiders.take(f.authorId);
    if (text === null) return drop("outsider_cooldown", "outsider");
    return { action: "outsider_reply", role: "outsider", text };
  }

  /** The upstream plugin's rules for people. */
  function upstreamDecision(f: MessageFacts, access: Access, role: PersonRole): Decision {
    if (f.isDM) {
      if (access.allowFrom.includes(f.authorId)) return accepted(f, access, role);
      if (access.dmPolicy === "allowlist") return drop("dm_not_allowed", role);
      return pairing(f, access, role);
    }
    // We key on channel ID (not guild ID), so the user opts in per channel.
    const policy = access.groups[policyChannel(f)];
    if (!policy) return drop("channel_not_enabled", role);
    const allowFrom = policy.allowFrom ?? [];
    if (allowFrom.length > 0 && !allowFrom.includes(f.authorId))
      return drop("not_in_channel_allowlist", role);
    const requireMention = policy.requireMention ?? true;
    const mentioned =
      f.mentionsMe ||
      f.broadMention ||
      f.repliesToMe ||
      matchesMentionPattern(f.content, access.mentionPatterns);
    if (requireMention && !mentioned) return drop("not_mentioned", role);
    return accepted(f, access, role);
  }

  /**
   * A person passed the upstream rules. Only a dev on the DM allowlist (the
   * people who get permission prompts) can answer one; anyone else's
   * "yes abcde" is plain chat.
   */
  function accepted(f: MessageFacts, access: Access, role: PersonRole): Decision {
    if (role === "dev" && access.allowFrom.includes(f.authorId)) {
      const m = PERMISSION_REPLY_RE.exec(f.content);
      if (m) {
        return {
          action: "permission",
          role: "dev",
          requestId: m[2]!.toLowerCase(),
          behavior: m[1]!.toLowerCase().startsWith("y") ? "allow" : "deny",
        };
      }
    }
    return { action: "deliver", role };
  }

  function pairing(f: MessageFacts, access: Access, role: PersonRole): Decision {
    // Existing code for this sender: reply twice max (initial + one reminder), then go silent.
    for (const [code, p] of Object.entries(access.pending)) {
      if (p.senderId === f.authorId) {
        if ((p.replies ?? 1) >= MAX_PAIRING_REPLIES) return drop("pairing_reply_limit", role);
        p.replies = (p.replies ?? 1) + 1;
        return { action: "pair", role, code, isResend: true };
      }
    }
    // Cap pending at 3. Extra attempts are silently dropped.
    if (Object.keys(access.pending).length >= MAX_PENDING) return drop("pairing_full", role);
    const code = pairingCode();
    const createdAt = now();
    access.pending[code] = {
      senderId: f.authorId,
      chatId: f.channelId, // DM channel ID — used later to confirm approval
      createdAt,
      expiresAt: createdAt + PAIRING_TTL_MS,
      replies: 1,
    };
    return { action: "pair", role, code, isResend: false };
  }

  return { decide, loop, outsiders };
}
