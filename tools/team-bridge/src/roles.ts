/**
 * Who sent a message, as far as the team is concerned.
 *
 *   dev      a human listed in team.json devs, or holding one of devRoles
 *   agent    a bot listed in team.json teammateBots, or holding one of agentRoles
 *   guest    a human holding one of guestRoles: heard like a dev, but never
 *            answers permission prompts
 *   outsider any other human
 *
 * Any other bot (webhooks, CI, music bots) has no role and is dropped.
 * Discord role IDs come with every guild message (message.member.roles), so
 * no privileged intent is needed. DMs carry no roles: there only the ID
 * lists count.
 */

import { SNOWFLAKE_RE, type TeamConfig } from "./config.ts";

export type Role = "dev" | "agent" | "guest" | "outsider";

/** roleIds: the author's Discord role IDs in the guild; empty in DMs. */
export type Sender = { id: string; bot: boolean; roleIds?: readonly string[] };

type RoleLists = Pick<TeamConfig, "devs" | "teammateBots"> &
  Partial<Pick<TeamConfig, "devRoles" | "agentRoles" | "guestRoles">>;

function holdsAny(
  roleIds: readonly string[] | undefined,
  wanted: readonly string[] | undefined,
): boolean {
  if (!roleIds || !wanted || wanted.length === 0) return false;
  return roleIds.some((id) => wanted.includes(id));
}

/** The sender's role, or null for a bot outside the team. The bot flag wins: a human is never an agent. */
export function senderRole(sender: Sender, team: RoleLists): Role | null {
  if (sender.bot) {
    if (team.teammateBots.includes(sender.id)) return "agent";
    return holdsAny(sender.roleIds, team.agentRoles) ? "agent" : null;
  }
  if (team.devs.includes(sender.id) || holdsAny(sender.roleIds, team.devRoles)) return "dev";
  if (holdsAny(sender.roleIds, team.guestRoles)) return "guest";
  return "outsider";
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
