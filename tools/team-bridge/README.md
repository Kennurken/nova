# Nova team bridge

Fork of the official Discord channel plugin for Claude Code (Apache-2.0, see `LICENSE`). Changed for Nova: `server.ts` sends every inbound message through `src/gate.ts` with the slot's `team.json`, so teammate bots hear each other, ping-pong is cut by a loop breaker, outsiders get a canned reply from the bridge, and the model sees each sender's role. The upstream instructions below still apply to `access.json`.

## Team setup

The bridge reads its state from `NOVA_TEAM_STATE_DIR` (`tools/agents/run-slot.sh` sets it to `~/.nova/slots/<slot>/`): `.env` with `DISCORD_BOT_TOKEN` (mode 600), `access.json`, `team.json`. Start from `examples/team.ken-2.json` and `examples/access.ken-2.json` (slot `tyoma`: `examples/team.tyoma.json` and `examples/access.tyoma.json`, ready to copy as is).

| Role | Who | What reaches the model |
| :--- | :--- | :--- |
| `dev` | ID in `devs`, or a role in `devRoles` (TEAM: Developer, Nova Team) | upstream rules: opted-in channels, `requireMention`, DM allowlist; may answer permission prompts from the DM allowlist |
| `agent` | bot ID in `teammateBots`, or a bot with a role in `agentRoles` (TEAM: Agent, Nova AI) | only when it @mentions this bot or replies to it, in an opted-in channel; then the loop breaker (`loop` in `team.json`) |
| `guest` | person with a role in `guestRoles` (TEAM: Guest) | same rules as `dev`, but never answers permission prompts |
| `outsider` | anyone else | `outsider.mode`: `reply` (canned line from the bridge, the model sees nothing), `silent` or `deliver` |

Any other bot is dropped. Discord roles come with every guild message, so no privileged intent is needed; DMs carry no roles, there only the ID lists count. A tripped loop breaker reacts 🛑 and tells the model once with `event="loop_breaker"`.

# Upstream: Discord

Connect a Discord bot to your Claude Code with an MCP server.

When the bot receives a message, the MCP server forwards it to Claude and provides tools to reply, react, and edit messages.

## Prerequisites

- [Bun](https://bun.sh) — the MCP server runs on Bun. Install with `curl -fsSL https://bun.sh/install | bash`.

## Quick Setup
> Default pairing flow for a single-user DM bot. See [ACCESS.md](./ACCESS.md) for groups and multi-user setups.

**1. Create a Discord application and bot.**

Go to the [Discord Developer Portal](https://discord.com/developers/applications) and click **New Application**. Give it a name.

Navigate to **Bot** in the sidebar. Give your bot a username.

Scroll down to **Privileged Gateway Intents** and enable **Message Content Intent** — without this the bot receives messages with empty content.

**2. Generate a bot token.**

Still on the **Bot** page, scroll up to **Token** and press **Reset Token**. Copy the token — it's only shown once. Hold onto it for step 5.

**3. Invite the bot to a server.**

Discord won't let you DM a bot unless you share a server with it.

Navigate to **OAuth2** → **URL Generator**. Select the `bot` scope. Under **Bot Permissions**, enable:

- View Channels
- Send Messages
- Send Messages in Threads
- Create Public Threads
- Read Message History
- Attach Files
- Add Reactions

Integration type: **Guild Install**. Copy the **Generated URL**, open it, and add the bot to any server you're in.

> For DM-only use you technically need zero permissions — but enabling them now saves a trip back when you want guild channels later.

**4. Install the plugin.**

These are Claude Code commands — run `claude` to start a session first.

Install the plugin:
```
/plugin install discord@claude-plugins-official
```

**5. Give the server the token.**

```
/discord:configure MTIz...
```

Writes `DISCORD_BOT_TOKEN=...` to `~/.claude/channels/discord/.env`. You can also write that file by hand, or set the variable in your shell environment — shell takes precedence.

> To run multiple bots on one machine (different tokens, separate allowlists), point `DISCORD_STATE_DIR` at a different directory per instance.

**6. Relaunch with the channel flag.**

The server won't connect without this — exit your session and start a new one:

```sh
claude --channels plugin:discord@claude-plugins-official
```

**7. Pair.**

With Claude Code running from the previous step, DM your bot on Discord — it replies with a pairing code. If the bot doesn't respond, make sure your session is running with `--channels`. In your Claude Code session:

```
/discord:access pair <code>
```

Your next DM reaches the assistant.

**8. Lock it down.**

Pairing is for capturing IDs. Once you're in, switch to `allowlist` so strangers don't get pairing-code replies. Ask Claude to do it, or `/discord:access policy allowlist` directly.

## Access control

See **[ACCESS.md](./ACCESS.md)** for DM policies, guild channels, mention detection, delivery config, skill commands, and the `access.json` schema.

Quick reference: IDs are Discord **snowflakes** (numeric — enable Developer Mode, right-click → Copy ID). Default policy is `pairing`. Guild channels are opt-in per channel ID.

## Tools exposed to the assistant

| Tool | Purpose |
| --- | --- |
| `reply` | Send to a channel. Takes `chat_id` + `text`, optionally `reply_to` (message ID) for native threading and `files` (absolute paths) for attachments — max 10 files, 25MB each. Auto-chunks; files attach to the first chunk. Returns the sent message ID(s). |
| `react` | Add an emoji reaction to any message by ID. Unicode emoji work directly; custom emoji need `<:name:id>` form. |
| `list_emojis` | List the custom emoji the bot can use in a chat, in the `<:name:id>` form `react` and `reply` need. A server channel lists that server's emoji; a DM lists those of servers with an opted-in channel. The application's own emoji (Developer Portal → Emojis) are always included. Optional `query` filters by name; capped at 200 per call. |
| `edit_message` | Edit a message the bot previously sent. Useful for "working…" → result progress updates. Only works on the bot's own messages. |
| `fetch_messages` | Pull recent history from a channel (oldest-first). Capped at 100 per call. Each line includes the message ID so the model can `reply_to` it; messages with attachments are marked `+Natt`. Discord's search API isn't exposed to bots, so this is the only lookback. |
| `download_attachment` | Download all attachments from a specific message by ID to `~/.claude/channels/discord/inbox/`. Returns file paths + metadata. Use when `fetch_messages` shows a message has attachments. |
| `create_thread` | Start a public thread in an opted-in text or announcement channel. Takes `chat_id` + `name`, optionally `message_id` to start from a message. Returns the thread ID, which works as `chat_id` in the other tools. The thread follows its parent channel's access rules. Needs the Create Public Threads permission — if you invited the bot without it, add it to the bot's role. |

Inbound messages trigger a typing indicator automatically — Discord shows
"botname is typing…" while the assistant works on a response.

## Attachments

Attachments are **not** auto-downloaded. The `<channel>` notification lists
each attachment's name, type, and size — the assistant calls
`download_attachment(chat_id, message_id)` when it actually wants the file.
Downloads land in `~/.claude/channels/discord/inbox/`.

Same path for attachments on historical messages found via `fetch_messages`
(messages with attachments are marked `+Natt`).
