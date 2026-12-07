#!/usr/bin/env node
// Приводит каналы категории Nova · ИИ к tools/discord-setup/layout.json.
// По умолчанию только показывает план. Менять: --apply. Удалять устаревший канал: --apply --delete <имя>.
// Токен — бот с правом Manage Channels (AI · Ken 1), только из окружения: DISCORD_BOT_TOKEN.
import { readFileSync } from "node:fs";
import { plan } from "./plan.mjs";

const API = "https://discord.com/api/v10";
const args = process.argv.slice(2);
const apply = args.includes("--apply");
const deleteLegacy = args.flatMap((a, i) => (a === "--delete" && args[i + 1] ? [args[i + 1]] : []));
const token = process.env.DISCORD_BOT_TOKEN;
if (!token) {
  console.error("нет DISCORD_BOT_TOKEN (бот AI · Ken 1, право Manage Channels)");
  process.exit(1);
}
const layout = JSON.parse(readFileSync(new URL("./layout.json", import.meta.url), "utf8"));

async function call(method, path, body) {
  for (;;) {
    const res = await fetch(API + path, {
      method,
      headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 429) {
      const wait = Number((await res.json()).retry_after ?? 1);
      await new Promise((r) => setTimeout(r, Math.ceil(wait * 1000)));
      continue;
    }
    if (res.status === 204) return null;
    const data = await res.json().catch(() => null);
    if (!res.ok)
      throw Object.assign(new Error(`${method} ${path}: ${res.status} ${data?.message ?? ""}`), {
        status: res.status,
      });
    return data;
  }
}

const existing = await call("GET", `/guilds/${layout.guildId}/channels`);
const actions = plan(layout, existing, { deleteLegacy });

if (actions.length === 0) {
  console.log("всё уже совпадает с layout.json");
  process.exit(0);
}
for (const a of actions) {
  const label = {
    create: "создать",
    topic: "обновить тему",
    delete: "УДАЛИТЬ (история пропадёт)",
    "keep-legacy": "оставить (удаление: --delete " + a.name + ")",
  }[a.kind];
  console.log(`${apply ? "→" : "план:"} #${a.name}: ${label}`);
}
if (!apply) {
  console.log("\nэто план. Применить: --apply");
  process.exit(0);
}

const created = {};
for (const a of actions) {
  if (a.kind === "create") {
    const ch = await call("POST", `/guilds/${layout.guildId}/channels`, a.body);
    created[a.name] = ch.id;
    if (a.pin) {
      const msg = await call("POST", `/channels/${ch.id}/messages`, { content: a.pin });
      try {
        await call("PUT", `/channels/${ch.id}/pins/${msg.id}`);
      } catch (e) {
        console.log(
          `  #${a.name}: правила отправлены, но закрепить не вышло (${e.status}) — закрепи вручную`,
        );
      }
    }
  } else if (a.kind === "topic") {
    await call("PATCH", `/channels/${a.id}`, a.body);
  } else if (a.kind === "delete") {
    await call("DELETE", `/channels/${a.id}`);
  }
}
if (Object.keys(created).length) {
  console.log("\nID новых каналов (вписать в docs/team/DISCORD.md и team.json слотов):");
  console.log(JSON.stringify(created, null, 2));
}
