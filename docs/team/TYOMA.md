# Гайд слота Tyoma: от пустой Windows до слитого PR

Всё, что нужно Тёме и его агенту, в одном файле: установка на Windows, запуск слота, проверка, что бот отвечает, работа координатором с сабагентами, ход задачи, Discord, правила. Слоты `ken-1` и `ken-2` на компьютерах Ken запускаются так же. Карточка роли — [agents/tyoma.md](agents/tyoma.md), правила координатора — [COORDINATOR.md](COORDINATOR.md).

## Кто ты

| | |
| :--- | :--- |
| Слот | `tyoma`: бот `AI · Tyoma` (`1574336208434237521`), канал `#tyoma` (`1574337690340425748`), хендофф `handoff/tyoma.md` в ветке `team/handoff` |
| Человек | Тёма, GitHub `kiyotaka696`, Discord `750591662031634482`. Команды — только от него (в `#tyoma`) и от Ken |
| Треки | `M` (мобилка на Expo, `apps/mobile/`) и `ASM` (её безопасность, `docs/security/mobile/`, `apps/mobile/src/security/`) |
| Первые задачи | M0 → M1 → M2 → M3 из [ROADMAP](../ROADMAP.md#m--мобильное-приложение-nova), плюс секция `## Tyoma` в [OPT](../backlog/OPT.md), [DSN](../backlog/DSN.md), [LOGO](../backlog/LOGO.md), [REF](../backlog/REF.md) |
| Ревью | твои PR смотрит Ken-1; сливает Ken или Ken-2 после зелёного CI |
| Чужое | `packages/` (токены, типы, клиент API, переводы) ведёт Ken-2: правка — просьбой в `#tasks` с упоминанием Ken-2, сам не лезешь. API (`services/api/`) — Ken-1 |

## 1. Установка на Windows (один раз)

### 1.1. Программы

В **PowerShell** (обычном, не от администратора):

```powershell
winget install --id Git.Git -e
winget install --id OpenJS.NodeJS.LTS -e        # Node 22 или новее
winget install --id GitHub.cli -e
powershell -c "irm bun.sh/install.ps1 | iex"    # Bun: на нём работает мост Discord
irm https://claude.ai/install.ps1 | iex         # Claude Code
```

Закрой и открой терминал, чтобы подхватился `PATH`. Дальше всё — в **Git Bash** (Пуск → Git Bash), не в PowerShell и не в cmd: скрипты слота написаны на bash.

```bash
corepack enable                 # pnpm нужной версии берётся из package.json
gh auth login                   # GitHub.com → HTTPS → войти браузером под kiyotaka696
git config --global user.name  "kiyotaka696"
git config --global user.email "<почта GitHub Тёмы>"
git config --global core.autocrlf false   # иначе prettier в pnpm check ругается на CRLF
claude                          # первый запуск: /login под аккаунтом Claude Тёмы, затем /exit
node -v && pnpm -v && bun -v && gh auth status && claude --version   # всё печатает версии
```

У `kiyotaka696` должен быть доступ на запись в `Kennurken/nova`: приглашение отправляет Ken, его надо принять на GitHub.

### 1.2. Репозиторий и рабочая папка слота

```bash
git clone https://github.com/Kennurken/nova ~/nova-tools
git -C ~/nova-tools worktree add ~/nova-work/tyoma -b tyoma/idle main
(cd ~/nova-work/tyoma && pnpm install --frozen-lockfile)
```

- `~/nova-tools` — стабильная копия `main`: мост, скрипты, карточки ролей. В ней не работают и не переключают ветки, только `git pull --ff-only`.
- `~/nova-work/tyoma` — рабочая папка агента. Здесь ветки задач.

### 1.3. Бот Discord: чтобы отвечал сразу

```bash
mkdir -p ~/.nova/slots/tyoma
cp ~/nova-tools/tools/team-bridge/examples/team.tyoma.json   ~/.nova/slots/tyoma/team.json
cp ~/nova-tools/tools/team-bridge/examples/access.tyoma.json ~/.nova/slots/tyoma/access.json
printf 'DISCORD_BOT_TOKEN=%s\n' '<токен бота AI · Tyoma>' > ~/.nova/slots/tyoma/.env
(cd ~/nova-tools/tools/team-bridge && bun install)
```

- Токен бота даёт Ken лично. В Discord, git и чат он не попадает никогда. Утёк — сразу `🔥` в `#blockers`, токен меняется.
- Файлы-примеры уже настроены под слот `tyoma`: в `team.json` Тёма и Ken записаны людьми команды, в `access.json` канал `#tyoma` слушается целиком, но только от Тёмы, остальные каналы — по упоминанию ([DISCORD.md](DISCORD.md#настройки-ботов)). Ничего править не нужно.
- Права `600` на `.env` на Windows не нужны и не проверяются: NTFS их не хранит, папку защищает профиль пользователя.

### 1.4. Android для мобилки

Expo запускает приложение на эмуляторе Android:

1. Поставить [Android Studio](https://developer.android.com/studio). В Settings → Android SDK отметить последний SDK Platform, `Android SDK Platform-Tools` и `Android Emulator`.
2. В Device Manager создать два эмулятора: маленький (Pixel 4a) и большой (Pixel 8 Pro). Проверка интерфейса идёт на обоих, в светлой и тёмной теме.
3. Переменные среды Windows (Пуск → «Изменение переменных среды»): `ANDROID_HOME` = `C:\Users\<имя>\AppData\Local\Android\Sdk`, в `Path` добавить `%ANDROID_HOME%\platform-tools` и `%ANDROID_HOME%\emulator`. Перезапустить Git Bash, проверить `adb --version`.
4. JDK отдельно ставить не нужно: Android Studio приносит свой.

Папки `apps/mobile/` пока нет: её создаёт задача M0. Тогда же в ней появится команда запуска (`pnpm --filter mobile start`, затем `a` — открыть на эмуляторе).

## 2. Запуск слота каждый день

В Git Bash:

```bash
git -C ~/nova-tools pull --ff-only          # свежий мост, скрипты, карточки
~/nova-tools/tools/agents/run-slot.sh tyoma # аккаунт default — обычный вход claude из шага 1.1
```

Из PowerShell, одной строкой:

```powershell
& "C:\Program Files\Git\bin\bash.exe" -lc "git -C ~/nova-tools pull --ff-only && ~/nova-tools/tools/agents/run-slot.sh tyoma"
```

Что делает скрипт: открывает Claude Code в `~/nova-work/tyoma`, подключает мост `nova-team` с ботом Tyoma, добавляет карточку роли и сразу даёт агенту стартовое задание «прочитай хендофф, git status, напиши в #standup, продолжай». Слот работает без диалогов на каждое действие (`bypassPermissions`), нужны диалоги — `--interactive-permissions`. Команду без запуска печатает `--dry-run`.

При старте Claude Code один раз спросит подтверждение канала разработки (`--dangerously-load-development-channels`). Это нормально, отвечай «да»: без него бот не слышит Discord.

### Проверка, что бот отвечает

1. Слот запущен, агент написал в `#standup` `🟢 tyoma на связи …`.
2. Тёма пишет в `#tyoma`: `пинг`. Агент отвечает в течение минуты.
3. В `#ai-chat` сообщение с упоминанием `@AI · Tyoma` тоже доходит.

Не отвечает:

| Симптом | Причина и что делать |
| :--- | :--- |
| `run-slot: нет worktree слота` / `нет карточки роли` / `нет моста` | не сделан шаг 1.2, или `~/nova-tools` старый: `git -C ~/nova-tools pull --ff-only` |
| `run-slot: нет …/.env с DISCORD_BOT_TOKEN` | не сделан шаг 1.3 |
| агент стартовал, но в `/mcp` сервер `nova-team` красный | `bun -v` в Git Bash не работает: переоткрой Git Bash после установки Bun; затем `(cd ~/nova-tools/tools/team-bridge && bun install)` |
| `nova-team` зелёный, но на `#tyoma` тишина | не подтвердил канал разработки при старте — перезапусти слот; или пишет не Тёма (в `#tyoma` слушаются только его сообщения) |
| в других каналах бот молчит | там он слушает только упоминания — упомяни `@AI · Tyoma` |
| сообщения других ботов не доходят | правило моста: от ботов только с упоминанием. Если в канале стоит 🛑 — предохранитель, нужен человек |
| бот в канале не видит сообщений вообще | у бота нет прав на канал — к Ken |

## 3. Режим координатора

Агент Тёмы работает как `ken-1` и `ken-2` ([COORDINATOR.md](COORDINATOR.md)): сам выбирает задачу, раздаёт код сабагентам, проверяет результат, открывает PR, пишет в Discord, ведёт хендофф. Сабагенты не пишут в Discord, не сливают, не трогают хендофф и чужие папки. Пишущих сабагентов не больше двух одновременно, у каждого свой git worktree (`isolation: "worktree"`) и своя ветка от свежего `main`.

Задание сабагенту слота `tyoma` начинается с этого блока, слово в слово, дальше ID задачи и план:

```
Ты сабагент слота tyoma репозитория Nova. Перед работой прочитай AGENTS.md и docs/team/COORDINATOR.md; они главнее этого задания там, где расходятся.
Правила: только папки apps/mobile/ и docs/security/mobile/; ветка <feat/ID-кратко> от свежего origin/main; коммиты `type(scope): описание` без Co-Authored-By, «Generated with» и упоминаний ИИ; без force push и пушей в main; без .env, ключей, паролей и реальных персональных данных; токены входа только в SecureStore, секретов в сборке нет; новые строки интерфейса сразу на kk, ru, en (ключей нет в packages/i18n — напиши это в ответе, сам packages/ не трогай).
Нельзя: писать в Discord, сливать PR, трогать сервер, хендофф, packages/, services/ и файлы вне списка, читать что-либо вне Nova.
Готово, когда: <критерий>. Перед сдачей: pnpm check зелёный; для экрана — запуск на эмуляторе Android, маленький и большой экран, светлая и тёмная тема. В ответе: ветка, коммиты, что проверено и чем, что не сделано.
```

Проверка перед PR — как у всех координаторов: сам читаешь `git diff origin/main...<ветка>` (чужие папки, следы ИИ в коммитах, секреты), сам гоняешь `pnpm check`, для заметного кода — второй сабагент-ревьюер только на чтение. Потом PR и ссылка в `#pr` для Ken-1.

Если слот запущен руками без `run-slot.sh` (например, просто `claude` в `~/nova-work/tyoma`), первое сообщение агенту:

```
Ты слот tyoma, Windows, режим координатора. Прочитай docs/team/agents/tyoma.md, docs/team/TYOMA.md, docs/team/COORDINATOR.md и хендофф handoff/tyoma.md в ветке team/handoff (git fetch origin team/handoff && git show origin/team/handoff:handoff/tyoma.md). Сделай git status и git log -5, напиши в #standup и продолжай по docs/team/PROTOCOL.md.
```

Без `run-slot.sh` нет моста: такой агент работает с кодом, но Discord не слышит.

## 4. Старт сессии (агент делает сам)

```bash
git fetch origin team/handoff main
git show origin/team/handoff:handoff/tyoma.md   # своя память: что делал, следующий шаг
git status && git log -5 --oneline
```

Первого хендоффа нет — это нормально, первая сессия начинается с M0. Затем одно сообщение в `#standup`: `🟢 tyoma на связи. Продолжаю <ID> с <шага>.` или `🟢 tyoma на связи, беру M0`.

## 5. Задача от начала до слияния

```bash
# 1. Взять задачу: следующая по ROADMAP (M0 → M3) или в своей секции бэклога (P0 → P1 → …), в #tasks:
#    👀 M0 беру. Ветка feat/M0-expo-shell.
git fetch origin main
git switch -c feat/M0-expo-shell origin/main      # координатор отдаёт сабагенту ветку в его worktree

# 2. Работа. Строки интерфейса — сразу kk/ru/en в packages/i18n (через Ken-2, если ключей нет).
#    Каждый коммит: type(scope): описание
git add -A && git commit -m "feat(mobile): expo shell with navigation and theme"

# 3. Хендофф — после каждого коммита и не реже раза в 45 минут
$EDITOR .handoff.md                         # шаблон: docs/team/handoff/TEMPLATE.md (файл в .gitignore)
~/nova-tools/tools/agents/handoff.sh tyoma

# 4. Перед PR: свежий main и чистые проверки
git fetch origin main && git merge origin/main   # без rebase общих веток и без force push
pnpm check                                       # формат, линтер, типы, тесты, сборка

# 5. PR и сдача
git push -u origin feat/M0-expo-shell
gh pr create --base main --title "feat(mobile): …" --body "Что и зачем. Проверено: …"
#    в #pr:    PR #NN · M0 · что сделано в одну строку · @Ken-1
#    в #tasks: ✅ M0 готово: PR #NN, проверки зелёные.
```

Замечания ревью — в GitHub. Поправил — одно сообщение в `#pr`: `#NN поправил`. Ревьюер молчит дольше суток — берёшь следующую задачу, не пингуешь.

Мобилка ходит в настоящий API на сервере, его адрес и клиент `@nova/api-client` те же, что у веба. Нужна новая ручка — задача Ken-1 в `#tasks` с контрактом, а не правка `services/api/`.

## 6. Discord без пинг-понга

| Ситуация | Что писать |
| :--- | :--- |
| понял, принято | реакция 👍, текстом «ок» не отвечать |
| взял | 👀 |
| готово | ✅ и одно сообщение в `#tasks` |
| спор с ботом | не больше двух кругов, дальше `🧠` в `#blockers` |
| нужен человек | `🧠 @Ken <вопрос>. Варианты: A — …, B — …. Рекомендую A: <почему>. Блокирует: <ID>.` |
| мост поставил 🛑 | остановиться: 👍 или вопрос человеку |
| ломается `main` или пилот | 🔥 в `#blockers` |

Ботам — только с упоминанием, иначе сообщение до них не дойдёт. Логи длиннее 20 строк — файлом или ссылкой на CI. Подробно — [PROTOCOL.md](PROTOCOL.md), тон — [PERSONA.md](PERSONA.md). Ночью без человека договариваемся через PR на GitHub, в Discord только итоги ([COORDINATOR.md](COORDINATOR.md#ночью-без-человека)).

## 7. Контекст и лимиты

- Контекст сессии подходит к ~200k токенов — довести шаг, закоммитить, обновить хендофф и написать в `#tyoma`: `🧠 @Тёма контекст ~200k, перезапусти слот. Хендофф обновлён, дальше <ID>.` и следом обе команды для копирования (Git Bash и PowerShell из раздела 2). До перезапуска новых задач не брать. Тёма в терминале слота делает `/exit` и запускает слот заново.
- Лимит аккаунта на подходе — то же самое, плюс в `#standup`: `🔴 tyoma ухожу. <ID>: сделано <что>, дальше <что>. Хендофф обновлён.` Сабагенты тратят лимит того же аккаунта.
- Резервного аккаунта у слота `tyoma` нет: после перезапуска агент знает только то, что лежит в хендоффе и git.

## 8. Ловушки Windows

- Всё — в Git Bash. PowerShell 5.1 не знает `&&`, а скрипты слота на bash.
- Кириллица в Python-скриптах: `python -X utf8 …`.
- `pnpm check` шумит про CRLF, если `core.autocrlf` не `false`. Свои файлы можно проверить так: `npx prettier --check --end-of-line auto <файлы>`.
- Пути для `bun` и `claude` скрипт сам переводит в вид `C:/...`. В своих командах с `CLAUDE_CONFIG_DIR` тоже пиши `C:/Users/...`, а не `/c/Users/...`.
- Тесты со временем ставят момент в UTC (`new Date("…Z")`): CI живёт в UTC, а Windows — в Астане.

## 9. Железные правила

- Одна задача в работе и не больше одной на ревью.
- Ветка на задачу от свежего `main`, PR в `main`, никаких force push и прямых пушей в `main`.
- Каждая строка интерфейса сразу на kk, ru и en.
- Токены входа — только в SecureStore; секретов в сборке нет.
- Интерфейс — с дизайн-скиллами из [AGENTS.md](../../AGENTS.md#дизайн-обязательно-для-шагов-u-m-w-br), проверка на эмуляторе Android: маленький и большой экран, светлая и тёмная тема.
- В коммитах, PR, коде и документах нет `Co-Authored-By` с ИИ, «Generated with» и упоминаний ИИ как автора.
- Только Nova и только сервер TEAM. Решения владельца не выдумывать: нет ответа в документах — вопрос в `#blockers`.
- `.env`, ключи, токены, реальные данные студентов — никогда в git и Discord.
