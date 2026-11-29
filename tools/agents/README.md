# tools/agents — слоты агентов, смена аккаунта, хендофф

Шаг `T1`. Скрипты для схемы «3 слота, 4 аккаунта» из [docs/team/SWAP.md](../../docs/team/SWAP.md).

| Скрипт | Что делает |
| :--- | :--- |
| `run-slot.sh <слот> [--account acc-N] [--dry-run] [--interactive-permissions]` | запускает Claude Code для слота: `CLAUDE_CONFIG_DIR` аккаунта, мост `zofu-team` с каталогом состояния слота, worktree слота, карточка роли через `--append-system-prompt-file`, стартовое сообщение «прочитай хендофф и продолжай», `--permission-mode bypassPermissions` (слот работает без человека рядом; гарантии — в правилах роли, не в диалогах на каждое действие) |
| `handoff.sh <слот>` | публикует `<worktree слота>/.handoff.md` как `handoff/<слот>.md` в ветку `team/handoff`: `pull --rebase`, коммит, push без force, блокировка на случай двух слотов на одной машине |

## Раскладка каталогов

По умолчанию (переопределяется `ZOFU_HOME`, `ZOFU_WORK_ROOT`, `ZOFU_TOOLS`):

```
~/zofu-tools/                стабильная копия main: мост, скрипты, карточки ролей
~/zofu-work/<слот>/          worktree слота
~/zofu-work/handoff/         worktree ветки team/handoff (создаётся handoff.sh)
~/.zofu/accounts/acc-N/      CLAUDE_CONFIG_DIR аккаунта (свой вход claude.ai)
~/.zofu/slots/<слот>/        .env (DISCORD_BOT_TOKEN, права 600), access.json, team.json; mcp.json пишет run-slot.sh
```

Аккаунты по умолчанию: `ken-1` → `acc-1`, `ken-2` → `acc-2`, `tyoma` → `default` (обычный `~/.claude` на компьютере Тёмы). Резерв — `acc-3`.

## Первый запуск (один раз)

1. Под пользователем `zofu-agent`: `git clone https://github.com/Kennurken/zofu ~/zofu-tools`, затем worktree на каждый слот: `git -C ~/zofu-tools worktree add ~/zofu-work/ken-1 -b ken-1/idle main` (то же для `ken-2`).
2. Вход в каждый аккаунт: `CLAUDE_CONFIG_DIR=~/.zofu/accounts/acc-1 claude`, затем `/login` (то же для `acc-2`, `acc-3`).
3. Каталог моста слота: `mkdir -p ~/.zofu/slots/ken-1 && chmod 700 ~/.zofu/slots/ken-1`, туда `.env` с `DISCORD_BOT_TOKEN=…` (права 600), `access.json` и `team.json` по [docs/team/DISCORD.md](../../docs/team/DISCORD.md#настройки-ботов) и примерам в `tools/team-bridge/examples/`.
4. Мост: `cd ~/zofu-tools/tools/team-bridge && bun install`.
5. Ветка хендоффов `team/handoff` уже есть на GitHub (её создаёт Ken один раз).

## Каждый день

```bash
~/zofu-tools/tools/agents/run-slot.sh ken-1
~/zofu-tools/tools/agents/run-slot.sh ken-2
```

Лимит Ken-2 кончился — закрыть сессию и запустить слот на резерве:

```bash
~/zofu-tools/tools/agents/run-slot.sh ken-2 --account acc-3
```

`--dry-run` печатает команду, ничего не запуская. Свой канал в research preview запускается только с флагом `--dangerously-load-development-channels` и только в интерактивной сессии: Claude Code спросит подтверждение при старте.

Слот стартует без диалогов на разрешение (`--permission-mode bypassPermissions`): он работает без человека рядом, а классификатор auto mode иначе блокирует даже то, что протокол слоту разрешает явно (например, слияние своих PR после зелёного CI, ruling 2026-11-29). Безопасность держат правила роли (AGENTS.md, карточка слота: нет force push, нет прямого пуша в `main`, никаких секретов в коммитах), а не проверка каждого шага. Нужны диалоги обратно (разовая ручная сессия, отладка) — `--interactive-permissions`.

Обновить мост и карточки: `git -C ~/zofu-tools pull --ff-only` (это стабильная копия, в ней не работают и не переключают ветки).

## Windows (Git Bash)

Слот можно запустить на Windows из Git Bash: `bash ~/zofu-tools/tools/agents/run-slot.sh ken-1 --account default`. `default` — обычный `~/.claude` без отдельного `CLAUDE_CONFIG_DIR`, резервным аккаунтом он не считается. Проверки прав `600` на `.env` на Windows нет: NTFS не хранит права POSIX, каталог слота защищает профиль пользователя. Пути для `bun` и `claude` скрипт переводит в вид `C:/...`.
