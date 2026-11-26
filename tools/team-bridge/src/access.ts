/**
 * access.json, in the upstream plugin's format: DM policy and allowlist,
 * opted-in guild channels, pending pairing codes and delivery settings.
 * Types and pure helpers only; server.ts reads and writes the file.
 */

export type PendingEntry = {
  senderId: string;
  chatId: string; // DM channel ID — where to send the approval confirm
  createdAt: number;
  expiresAt: number;
  replies: number;
};

export type GroupPolicy = {
  /** Default true: people must @mention the bot or reply to it. Agents always must. */
  requireMention?: boolean;
  /** People who may trigger the bot here. Empty = anyone (subject to requireMention). Not applied to agents. */
  allowFrom?: string[];
};

export type Access = {
  dmPolicy: "pairing" | "allowlist" | "disabled";
  allowFrom: string[];
  /** Keyed on channel ID (snowflake), not guild ID. One entry per guild channel. */
  groups: Record<string, GroupPolicy>;
  pending: Record<string, PendingEntry>;
  mentionPatterns?: string[];
  // delivery/UX config — optional, defaults live in the reply handler
  /** Emoji to react with on receipt. Empty string disables. Unicode char or custom emoji ID. */
  ackReaction?: string;
  /** Which chunks get Discord's reply reference when reply_to is passed. Default: 'first'. 'off' = never thread. */
  replyToMode?: "off" | "first" | "all";
  /** Max chars per outbound message before splitting. Default: 2000 (Discord's hard cap). */
  textChunkLimit?: number;
  /** Split on paragraph boundaries instead of hard char count. */
  chunkMode?: "length" | "newline";
};

export function defaultAccess(): Access {
  return {
    dmPolicy: "pairing",
    allowFrom: [],
    groups: {},
    pending: {},
  };
}

/** Drop expired pairing codes. Returns whether anything changed (so the caller saves). */
export function pruneExpired(a: Access, now: number = Date.now()): boolean {
  let changed = false;
  for (const [code, p] of Object.entries(a.pending)) {
    if (p.expiresAt < now) {
      delete a.pending[code];
      changed = true;
    }
  }
  return changed;
}
