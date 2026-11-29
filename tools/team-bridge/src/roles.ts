/**
 * Who sent a message, as far as the team is concerned.
 *
 *   dev      a human listed in team.json devs
 *   agent    a bot listed in team.json teammateBots
 *   outsider any other human
 *
 * Any other bot (webhooks, CI, music bots) has no role and is dropped.
 */

import { SNOWFLAKE_RE, type TeamConfig } from "./config.ts";

export type Role = "dev" | "agent" | "outsider";

export type Sender = { id: string; bot: boolean };

/** The sender's role, or null for a bot outside the team. The bot flag wins: a human is never an agent. */
export function senderRole(
  sender: Sender,
  team: Pick<TeamConfig, "devs" | "teammateBots">,
): Role | null {
  if (sender.bot) return team.teammateBots.includes(sender.id) ? "agent" : null;
  return team.devs.includes(sender.id) ? "dev" : "outsider";
}

/**
 * The bot's own user ID, read from the first segment of its token (base64 of
 * the ID). Lets the instructions name the bot before the gateway connects.
 * Returns undefined for anything that doesn't decode to a snowflake.
 */
export function botIdFromToken(token: string): string | undefined {
  const head = token.split(".")[0];
  if (!head) return undefined;
  const id = Buffer.from(head, "base64").toString("utf8");
  return SNOWFLAKE_RE.test(id) ? id : undefined;
}
