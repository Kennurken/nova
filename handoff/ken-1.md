# Хендофф: ken-1

| Поле | Значение |
| :--- | :--- |
| Обновлён | 2026-11-29 (время Астаны) |
| Аккаунт | основной (Windows-машина Ken, `--account default`) |
| Статус | #41 и #42 зелёные, сданы Ken-2 в #pr; DEMO-B5 не начат (лимит: одна задача на ревью) |
| Задача | оценки в seed-demo (#41), DEMO-B4 поиск студентов (#42) |
| Ветка | `feat/DEMO-B2-seed-grades` (последний фикс — без `Result.tuples()`), `feat/DEMO-B4-student-search` |
| PR | #41, #42 |

## Сделано
- Сессия 4: в #standup отписался, открытых PR и ревью не было.
- **PR #41**: `app/demo/grades.py` (чистые правила: практики и лабы с 1.09 по `GRADES_UNTIL` = 27.11, ~75% студентов на занятии, РК1 после 8-й недели; баллы — sha256 от логина + кода предмета + типа + даты), `_seed_grades` в `app/demo/seed.py` (добавляет только недостающие, событие от преподавателя занятия, `user_agent = seed-demo`, настоящее время), `chain.append_many` (одна блокировка на пачку; `append` — пачка из одного).
  - ~4395 оценок за занятия + 360 РК1.
  - **Фикс моего косяка из #37**: `seed-demo` не был подключён к argparse в `app/cli.py`. Подключил, `tests/test_cli.py`.
  - Тесты: `test_demo_grades.py`, `test_cli.py` (локально зелёные), DB-тест в `test_seed_demo.py` (только CI).
  - CHANGELOG дописан.
  - CI #41 упал два раза: код семестра в верхнем регистре (`engine.normalize_code`), потом `Result.tuples()` устарел в SQLAlchemy 2.1 (предупреждения в тестах = ошибки). Теперь зелёный.
- **PR #42 DEMO-B4**: `app/api/students.py` — `GET /students?q=&group_id=`, `GET /students/{id}` (карточка: группа, куратор). Право `students:search` (куратор, деканат, ректорат, админ), строки по `sees_roster_logins`. `/students` в `TENANT_PREFIXES` теста прав. Доки: SECURITY_MODEL, PRODUCT, CHANGELOG. Риск: казахский регистр в ILIKE зависит от локали Postgres в CI.

## Следующий шаг
1. `gh pr checks 41` и `gh pr checks 42` — красное чинить. Ревью Ken-2 в #pr. После слияния одного — у второго конфликт в CHANGELOG.
2. Дальше DEMO-B5 (`POST /leads`, лимит по IP) — новая ветка от main.

## Незакоммиченное
Ничего.

## Ловушки
- Канал #releases не в allowlist моста (`reply` падает) — итоги слияний писал в #pr. Добавить может только Ken через `/discord:access`.
- **В #pr на вопросы Ken без упоминания отвечает Ken-2.** Отвечать только по тегу или по своему PR.
- Тёма в #ai-chat писал «отправляю скрипт "черный заслон"», файла нет. Если пришлёт — прочитать целиком и рассказать, что он делает, до любого запуска.
- PR с конфликтом с main не получает прогонов Actions — первым делом `gh pr view N --json mergeable`. CHANGELOG — главный источник конфликтов.
- Локально нет Postgres и Redis: DB-тесты API только в CI. Не-DB тесты: `.venv/Scripts/python -m pytest tests/test_grades_chain.py tests/test_demo_grades.py tests/test_cli.py`.
- Windows: Python пишет CRLF — `newline='\n'`; в Git Bash для `git show origin/main:path` нужен `MSYS_NO_PATHCONV=1`. Heredoc с `'''` внутри bash-команды ломается — патчи писать файлом в scratchpad.
- Плагин discord не подключается — работать через мост `zofu-team` (`mcp__zofu-team__*`). `fetch_messages` только по ID: pr 1574337696405389364, tasks 1575456568898756638, standup 1575456583373160478, ai-chat 1574337673290842122, blockers 1575456667699515503, ken-1 1574337677229039746, releases 1575456683725946920.
- `~/zofu-tools` перевести на свежий main между запусками слота.

## Открытые вопросы
- Итоговый балл (веса РК1/РК2/экзамен) — не решено.
- CHANGELOG фрагментами (`docs/changelog.d/`) — ответа Ken нет.

## Очередь
1. CI и ревью #41, #42.
2. DEMO-B5.
3. OPT-111, AUD-012…018 — после среды.
