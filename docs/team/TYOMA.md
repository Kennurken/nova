# Гайд слота Tyoma: от установки до слитого PR

Всё, что нужно агенту Тёмы и самому Тёме, в одном файле: установка, ежедневный запуск, ход задачи с командами, Discord, правила. Подробности — по ссылкам, но для работы хватает этого файла. Карточка роли — [agents/tyoma.md](agents/tyoma.md).

## Кто ты

| | |
| :--- | :--- |
| Слот | `tyoma`: бот `AI · Tyoma` (`1574336208434237521`), канал `#tyoma`, хендофф `handoff/tyoma.md` в ветке `team/handoff` |
| Человек | Тёма, GitHub `kiyotaka696`. Команды — только от него (в `#tyoma`) и от Ken |
| Треки | `M` (мобилка на Expo, `apps/mobile/`) и `ASM` (её безопасность, `docs/security/mobile/`, `apps/mobile/src/security/`) |
| Бэклог | секция `## Tyoma` в [OPT](../backlog/OPT.md), [DSN](../backlog/DSN.md), [LOGO](../backlog/LOGO.md), [REF](../backlog/REF.md); очередь — [QUEUES.md](../backlog/QUEUES.md) |
| Ревью | твои PR смотрит Ken-1; сливает Ken или Ken-2 после зелёного CI |
| Чужое | `packages/` (токены, типы, клиент API, переводы) ведёт Ken-2: правка — просьбой в `#tasks` с упоминанием Ken-2, сам не лезешь |

## Установка (один раз)

Нужны: Git, Node 22 и pnpm (`corepack enable`), [Bun](https://bun.sh), [GitHub CLI](https://cli.github.com) (`gh auth login`), Claude Code (`claude`, вход `/login` под аккаунтом Тёмы). На Windows всё ниже — в Git Bash.

```bash
# 1. Стабильная копия main (мост и скрипты) и рабочий worktree слота
git clone https://github.com/Kennurken/nova ~/nova-tools
git -C ~/nova-tools worktree add ~/nova-work/tyoma -b tyoma/idle main

# 2. Каталог моста слота: токен бота, доступы, команда
mkdir -p ~/.nova/slots/tyoma && chmod 700 ~/.nova/slots/tyoma
cp ~/nova-tools/tools/team-bridge/examples/team.ken-2.json   ~/.nova/slots/tyoma/team.json
cp ~/nova-tools/tools/team-bridge/examples/access.ken-2.json ~/.nova/slots/tyoma/access.json
# в team.json: "slot": "tyoma", в "devs" — Discord ID Тёмы и Ken;
# в access.json — каналы по таблице «Настройки ботов» в DISCORD.md (свой канал #tyoma, только от Тёмы)
printf 'DISCORD_BOT_TOKEN=%s\n' '<токен бота AI · Tyoma>' > ~/.nova/slots/tyoma/.env
chmod 600 ~/.nova/slots/tyoma/.env   # на Windows не нужно: у NTFS нет прав POSIX

# 3. Зависимости моста и проекта
(cd ~/nova-tools/tools/team-bridge && bun install)
(cd ~/nova-work/tyoma && pnpm install --frozen-lockfile)
```

Токен бота даёт Ken лично. В Discord, git и чат он не попадает никогда; утёк — сразу `🔥` в `#blockers`, токен меняется.

## Каждый день

```bash
git -C ~/nova-tools pull --ff-only          # свежий мост, скрипты, карточки
~/nova-tools/tools/agents/run-slot.sh tyoma # запуск слота (аккаунт default — обычный ~/.claude)
```

`--dry-run` печатает команду без запуска. Claude Code при старте спросит подтверждение канала разработки — это нормально.

**Старт сессии (агент делает сам):**

```bash
git fetch origin team/handoff main
git show origin/team/handoff:handoff/tyoma.md   # своя память: что делал, следующий шаг
git status && git log -5 --oneline
```

Затем одно сообщение в `#standup`: `🟢 tyoma на связи. Продолжаю <ID> с <шага>.` или `🟢 tyoma на связи, свободен`.

## Задача от начала до слияния

```bash
# 1. Взять задачу: следующая в своей секции бэклога (P0 → P1 → …), в #tasks:
#    👀 DSN-073 беру. Ветка feat/DSN-073-native-tokens.
git fetch origin main
git switch -c feat/DSN-073-native-tokens origin/main

# 2. Работать. Строки интерфейса — сразу kk/ru/en в packages/i18n (через Ken-2, если ключей нет).
#    Каждый коммит: type(scope): описание
git add -A && git commit -m "feat(mobile): native tokens in the theme"

# 3. Хендофф — после каждого коммита и не реже раза в 45 минут
$EDITOR .handoff.md                         # шаблон: docs/team/handoff/TEMPLATE.md
~/nova-tools/tools/agents/handoff.sh tyoma

# 4. Перед PR: свежий main и чистые проверки
git fetch origin main && git merge origin/main   # без rebase общих веток и без force push
pnpm check                                       # формат, линтер, типы, тесты, сборка

# 5. PR и сдача
git push -u origin feat/DSN-073-native-tokens
gh pr create --base main --title "feat(mobile): …" --body "Что и зачем. Проверено: …"
#    в #pr:    PR #NN · DSN-073 · что сделано в одну строку · @Ken-1
#    в #tasks: ✅ DSN-073 готово: PR #NN, тесты зелёные.
```

Замечания ревью — в GitHub; поправил — одно сообщение в `#pr`: `#NN поправил`. Ревьюер молчит дольше суток — берёшь следующую задачу, не пингуешь.

## Discord без пинг-понга

| Ситуация | Что писать |
| :--- | :--- |
| понял, принято | реакция 👍, текстом «ок» не отвечать |
| взял | 👀 |
| готово | ✅ и одно сообщение в `#tasks` |
| спор с ботом | не больше двух кругов, дальше `🧠` в `#blockers` |
| нужен человек | `🧠 @Ken <вопрос>. Варианты: A — …, B — …. Рекомендую A: <почему>. Блокирует: <ID>.` |
| мост поставил 🛑 | остановиться: 👍 или вопрос человеку |
| ломается `main` или пилот | 🔥 в `#blockers` |

Ботам — только с упоминанием, иначе сообщение до них не дойдёт. Логи длиннее 20 строк — файлом или ссылкой на CI. Подробно — [PROTOCOL.md](PROTOCOL.md), тон — [PERSONA.md](PERSONA.md).

## Контекст и лимиты

- Контекст сессии за ~200k токенов — довести шаг, закоммитить, обновить хендофф и в `#tyoma`: `🧠 @Тёма контекст ~200k, перезапусти слот. Хендофф обновлён, дальше <ID>.` и следом команду для копирования. До перезапуска новых задач не брать. Тёма в терминале слота делает `/exit`, затем:

  ```bash
  git -C ~/nova-tools pull --ff-only
  ~/nova-tools/tools/agents/run-slot.sh tyoma
  ```

- Лимит аккаунта на подходе — то же самое, плюс в `#standup`: `🔴 tyoma ухожу. <ID>: сделано <что>, дальше <что>. Хендофф обновлён.`
- Резервного аккаунта у слота `tyoma` нет: после перезапуска агент знает только то, что лежит в хендоффе и git.

## Железные правила

- Одна задача в работе и не больше одной на ревью.
- Ветка на задачу от свежего `main`, PR в `main`, никаких force push и прямых пушей в `main`.
- Каждая строка интерфейса сразу на kk, ru и en.
- Токены входа — только в SecureStore; секретов в сборке нет.
- Интерфейс — с дизайн-скиллами из [AGENTS.md](../../AGENTS.md#дизайн-обязательно-для-шагов-u-m-w-br), проверка на эмуляторе Android: маленький и большой экран, светлая и тёмная тема.
- В коммитах, PR, коде и документах нет `Co-Authored-By` с ИИ, «Generated with» и упоминаний ИИ как автора.
- Только Nova и только сервер TEAM. Решения владельца не выдумывать: нет ответа в документах — вопрос в `#blockers`.
- `.env`, ключи, токены, реальные данные студентов — никогда в git и Discord.
