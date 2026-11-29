/**
 * Meta attributes of a channel event: what the model sees on the
 * <channel ...> tag. Keys are letters, digits and underscores only.
 */

import type { TeamConfig } from "./config.ts";
import type { Role } from "./roles.ts";

export const META_KEY_RE = /^[A-Za-z0-9_]+$/;

export type MetaFields = {
  chatId: string;
  messageId: string;
  user: string;
  userId: string;
  ts: string;
  role: Role;
  /** Channel name; for a thread, the parent channel's name. */
  channel?: string;
  /** Set when the message was posted in a thread (then chatId is the thread too). */
  threadId?: string;
  /** "name (type, NKB)" per attachment. */
  attachments?: string[];
  /** Service events from the bridge itself, e.g. "loop_breaker". */
  event?: string;
  reason?: string;
};

export function buildMeta(f: MetaFields): Record<string, string> {
  const meta: Record<string, string> = {
    chat_id: f.chatId,
    message_id: f.messageId,
    user: f.user,
    user_id: f.userId,
    ts: f.ts,
    role: f.role,
  };
  if (f.channel) meta.channel = f.channel;
  if (f.threadId) meta.thread_id = f.threadId;
  if (f.attachments && f.attachments.length > 0) {
    meta.attachment_count = String(f.attachments.length);
    meta.attachments = f.attachments.join("; ");
  }
  if (f.event) meta.event = f.event;
  if (f.reason) meta.reason = f.reason;
  return meta;
}

/**
 * Name for the `channel` meta: the team.json name of the channel (pass the
 * parent's ID for a thread), else the name Discord reports. Undefined for
 * DMs and nameless channels.
 */
export function channelLabel(
  team: Pick<TeamConfig, "channels">,
  channelId: string | undefined,
  discordName?: string | null,
): string | undefined {
  if (channelId !== undefined) {
    for (const [name, id] of Object.entries(team.channels)) {
      if (id === channelId) return name;
    }
  }
  return discordName || undefined;
}
