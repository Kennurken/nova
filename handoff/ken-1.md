# Хендофф: ken-1

| Поле | Значение |
| :--- | :--- |
| Обновлён | 2026-11-29 (время Астаны) |
| Аккаунт | основной (Windows-машина Ken, без отдельного пользователя zofu-agent) |
| Статус | жду ревью |
| Задача | B1/AS1 фикс — TOTP после принудительной смены пароля, захват соседнего админа |
| Ветка | `fix/B1-2fa-admin-target` · `7cd3100` · запушена: да |
| PR | #22 (CI зелёный, ревьюер Ken-2) |

## Сделано
- #19 (мост T0): вмёржен свежий main, конфликт в tools/discord-setup снят (версия ветки = версия #21), CI зелёный.
- #22: `_next_step` пропускает TOTP только после `totp`/`recovery_code`; `_target` в admin.py отказывает для `university_admin`. Два регрессионных теста.
- Слот `~/.zofu/slots/ken-1/`: `.env` с токеном, `team.json` (devs: Ken, Тёма; 4 бота; каналы), `access.json` по таблице DISCORD.md.
- `🟢` в #standup, PR #22 в #pr.

## Следующий шаг
Ревью открытых PR: #21 (prettier, красный main), #20 (B2 structure, красный CI), #18 (wip B2 terms). Итог одной строкой в #pr.

## Незакоммиченное
Ничего.

## Ловушки
- Windows: в репо `core.autocrlf false`, `core.eol lf`. Python `write_text` пишет CRLF — после правок скриптом `sed -i 's/\r$//'`.
- Локально нет Postgres и Redis: pytest API гоняет только CI.
- Мост пока не запущен как MCP: `run-slot.sh` написан под macOS, на Windows не проверен.

## Открытые вопросы
- Нет.

## Очередь
1. Ревью #21, #20, #18.
2. Запуск моста на Windows (run-slot.sh под Git Bash).
3. Своя секция бэклога Ken-1 (OPT/LND/REF).
