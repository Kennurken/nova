# Хендофф: ken-1

| Поле | Значение |
| :--- | :--- |
| Обновлён | 2026-11-29 (время Астаны) |
| Аккаунт | основной (Windows-машина Ken, `--account default`) |
| Статус | жду ревью |
| Задача | T0 — хвост: запуск слота на Windows |
| Ветка | `fix/T0-run-slot-windows` · запушена: да |
| PR | #24 (Windows в run-slot.sh) и #22 (фикс входа, CI зелёный) — оба ждут ревью Ken-2 |

## Сделано
- #19, #20, #21 слиты Ken. Подключение гейта в server.ts и роли сделал Ken-2 в #23 (слит) — мой коммит b9f1549 этим перекрыт, ветка `feat/T0-team-bridge` больше не нужна.
- В main не было Windows-части `run-slot.sh` (запушена после слияния #19) — вынесена в #24 + README и CHANGELOG.
- `~/zofu-tools` переключён на `origin/main` (4447036). `team.json` слота ken-1 проходит `parseTeamConfig` из main, тесты моста 122/122.

## Следующий шаг
Ken перезапускает слот (`bash ~/zofu-tools/tools/agents/run-slot.sh ken-1 --account default`), чтобы поднялся мост из main; затем бот-бот тест с Ken-2 в #tasks (он просил пингнуть). Параллельно — #18 (wip/B2-terms, 62 падающих теста, трек B, моё): подтянуть к main и доделать.

## Незакоммиченное
Ничего.

## Ловушки
- `~/zofu-tools` стоит detached на `origin/fix/T0-run-slot-windows` (= main 4447036 + #24): в main без #24 `run-slot.sh` на Windows падает на проверке прав `.env`. После слияния #24 — `git -C ~/zofu-tools checkout --detach origin/main`. Dry-run слота с этой копии проходит.
- Мост текущей сессии — ещё старый (с ветки #19), роли и гейт из #23 заработают после перезапуска.
- Windows: `core.autocrlf false`, `core.eol lf`; Python пишет CRLF — `newline='\n'`.
- Локально нет Postgres и Redis: pytest API гоняет только CI.

## Открытые вопросы
- Нет.

## Очередь
1. Ревью Ken-2 на #24, #22.
2. #18 wip/B2-terms — доделать.
3. Своя секция бэклога Ken-1 (OPT/LND/REF).
