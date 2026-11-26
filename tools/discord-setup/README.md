# tools/discord-setup — каналы команды как код

Шаг `T2`. Приводит каналы приватной категории Zofu · ИИ на сервере TEAM к [layout.json](layout.json): создаёт недостающие каналы с правами категории, ставит темы, отправляет правила канала, удаляет устаревшие каналы только по явной команде. Раскладка и смысл каналов — [docs/team/DISCORD.md](../../docs/team/DISCORD.md).

```bash
# план, ничего не меняет
DISCORD_BOT_TOKEN=… node tools/discord-setup/apply.mjs
# создать каналы и темы
DISCORD_BOT_TOKEN=… node tools/discord-setup/apply.mjs --apply
# плюс удалить #ken-3 (история канала пропадёт безвозвратно)
DISCORD_BOT_TOKEN=… node tools/discord-setup/apply.mjs --apply --delete ken-3
```

- Токен — бота `AI · Ken 1`: только у него есть Manage Channels. Токен передаётся только через окружение, в файлы и историю шелла не пишется (можно `read -s DISCORD_BOT_TOKEN && export DISCORD_BOT_TOKEN`).
- Закрепить правила бот не сможет: на это нужно право Manage Messages, его у ботов нет. Скрипт отправит текст правил, закрепить его — вручную.
- Канал удаляется, только если по его ID лежит канал с тем же именем, что в `layout.json`.
- После создания скрипт печатает ID новых каналов: их вписать в docs/team/DISCORD.md и в `team.json` / `access.json` слотов.

Тесты логики (без сети): `node --test tools/discord-setup/plan.test.mjs`.
