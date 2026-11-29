# Хендофф: ken-1

| Поле | Значение |
| :--- | :--- |
| Обновлён | 2026-11-29 (время Астаны) |
| Аккаунт | основной (Windows-машина Ken, без отдельного пользователя zofu-agent) |
| Статус | жду ревью |
| Задача | T0 — мост: гейт подключён к server.ts, роли сервера (dev/guest/agent) |
| Ветка | `feat/T0-team-bridge` · `ccfa834` · запушена: да |
| PR | #19 (мост), #22 (фикс входа, CI зелёный) — оба ждут ревью Ken-2 |

## Сделано
- #19 (мост T0): вмёржен свежий main, конфликт в tools/discord-setup снят (версия ветки = версия #21), CI зелёный.
- #22: `_next_step` пропускает TOTP только после `totp`/`recovery_code`; `_target` в admin.py отказывает для `university_admin`. Два регрессионных теста.
- Слот `~/.zofu/slots/ken-1/`: `.env` с токеном, `team.json` (devs: Ken, Тёма; 4 бота; каналы), `access.json` по таблице DISCORD.md.
- `🟢` в #standup, PR #22 в #pr.

## Следующий шаг
Живой тест моста: Ken запускает `bash ~/zofu-tools/tools/agents/run-slot.sh ken-1 --account default`, пишет в #ken-1; затем бот-бот тест, когда поднят Ken-2. После — Ревью открытых PR: #21 (prettier, красный main), #20 (B2 structure, красный CI), #18 (wip B2 terms). Итог одной строкой в #pr.

## Незакоммиченное
Ничего.

## Ловушки
- `~/zofu-tools` пока detached на `origin/feat/T0-team-bridge` (мост ещё не в main); после слияния #19 — `git checkout --detach origin/main`.
- На Windows слот запускать с `--account default` (основной ~/.claude, отдельных acc-N нет).
- Windows: в репо `core.autocrlf false`, `core.eol lf`. Python `write_text` пишет CRLF — после правок скриптом `sed -i 's/\r$//'`.
- Локально нет Postgres и Redis: pytest API гоняет только CI.

## Открытые вопросы
- Нет.

## Очередь
1. Ревью #21, #20, #18.
2. Запуск моста на Windows (run-slot.sh под Git Bash).
3. Своя секция бэклога Ken-1 (OPT/LND/REF).
