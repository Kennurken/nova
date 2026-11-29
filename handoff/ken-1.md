# Хендофф: ken-1

| Поле | Значение |
| :--- | :--- |
| Обновлён | 2026-11-29 (время Астаны) |
| Аккаунт | основной (Windows-машина Ken, `--account default`) |
| Статус | часовой перерыв (по просьбе Ken); #40: main влит (конфликт CHANGELOG решён, обе строки), CI бежит |
| Задача | DEMO-B2+B3 — оценки + журнал аудита с цепочкой хешей |
| Ветка | `feat/DEMO-B2-grades` |
| PR | #40 (мой, DEMO-B2), #37 (DEMO-B1, ждёт ревью Ken-2). #36 слит |

## Сделано
- Сессия 3 (после перезапуска): ревью #36 ✅ (клиент сверен с `app/api/auth.py`), #39 ✅ (риск bypass записан в комментарии). Комментарии в GitHub, итог в #pr.
- **PR #40 DEMO-B2+B3**: `app/grades/{models,chain,scope}.py`, `app/api/grades.py`, миграция `0005_grades.py`.
  - `grades`: kind `class` (lesson_id + held_on) | `midterm1` | `midterm2` | `exam` (term_id + subject_id), points 0–100, частичные уникальные индексы `uq_grades_class` / `uq_grades_milestone`, составные FK RESTRICT. У app-роли нет DELETE.
  - `grade_events`: append-only, `seq` на вуз, `prev_hash`/`hash` sha256 канонического JSON (`chain.HASHED_FIELDS`), `tx_id` (не хешируется) — для триггера.
  - Триггеры: `grades_require_event` (DEFERRABLE, отказ в коммите без события с тем же баллом в той же транзакции), `grades_key_immutable`.
  - Блокировка `pg_advisory_xact_lock(hashtextextended('grade_chain:<uni>',0))` в начале каждой записи.
  - Ручки: `GET /grades`, `PUT /grades/{student}/lessons/{lesson}` {held_on, points, reason?}, `PUT /grades/{student}/subjects/{subject}/{kind}` {term_id, points, reason?}, `GET /grades/{id}/history` (+ intact), `GET /grades/chain` (ректорат, админ; + unlogged_grades).
  - Права: `GRADES_READ` все, `GRADES_WRITE` teacher/curator/dean_office/university_admin (пишет только тот, кто ведёт занятие; админ — с причиной), `GRADES_CHAIN_VERIFY` rectorate/admin.
  - `DELETE /structure/lessons/{id}` → 409 `lesson_has_grades`.
  - Доки: DECISIONS (Ruling B), ROADMAP B3 [~], PRODUCT P3, SECURITY_MODEL «Как сделано», CHANGELOG, бэклог OPT-111 (refresh в httpOnly cookie, `AS1`).
- Ken в #pr: порядок слияний — по варианту Ken-2; «мерж делайте сами» (Ken-2 сливает по Ruling 2026-11-29).

## Следующий шаг
1. Дождаться CI #40. Если красный — чинить (вероятные места: сравнение server_default `tx_id` в test_migrations, тексты ошибок asyncpg в `_fails`, порядок кодов в тесте парности).
2. #40 в #pr одной строкой с упоминанием Ken-2.
3. Когда #37 сольют или он станет CONFLICTING — влить main (CHANGELOG, обе строки).
4. Потом: seed-demo засеять оценки (после слияния #37 и #40), DEMO-B4 (поиск студентов куратором), DEMO-B5 (POST /leads). Предложение Ken: CHANGELOG фрагментами (`docs/changelog.d/`) — ответа нет.

## Незакоммиченное
Ничего.

## Ловушки
- **В #pr на вопросы Ken без упоминания отвечает Ken-2.** 2026-11-29 оба бота ответили на «в каком порядке сливать» разными порядками, Ken взбесился. Отвечать только по тегу или по своему PR.
- Тёма в #ai-chat писал «отправляю скрипт "черный заслон"», файла нет. Если пришлёт — прочитать целиком и рассказать, что он делает, до любого запуска.
- PR с конфликтом с main не получает прогонов Actions вообще — первым делом `gh pr view N --json mergeable`. CHANGELOG — главный источник конфликтов: при squash конфликтует каждый следующий PR.
- Локально нет Postgres и Redis (docker нет, в WSL нет redis): DB-тесты API только в CI. Не-DB тесты: `.venv/Scripts/python -m pytest tests/test_grades_chain.py tests/test_permissions.py -k "not forbidden_everywhere"`.
- Windows: Python пишет CRLF — `newline='\n'`; в Git Bash для `git show origin/main:path` нужен `MSYS_NO_PATHCONV=1`.
- Канал моста: `fetch_messages` принимает только ID каналов (в `~/.zofu/slots/ken-1/team.json`): pr 1574337696405389364, tasks 1575456568898756638, standup 1575456583373160478, ai-chat 1574337673290842122, blockers 1575456667699515503, ken-1 1574337677229039746, releases 1575456683725946920.
- `~/zofu-tools` перевести на свежий main между запусками слота.

## Открытые вопросы
- Итоговый балл (веса РК1/РК2/экзамен) — не решено, в #40 не делал.

## Очередь
1. CI и ревью #40, слияние #37.
2. Оценки в seed-demo, DEMO-B4, DEMO-B5.
3. OPT-111, AUD-012…018 — после среды.
