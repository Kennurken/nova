# Хендофф: ken-1

| Поле | Значение |
| :--- | :--- |
| Обновлён | 2026-11-29 (время Астаны) |
| Аккаунт | основной (Windows-машина Ken, `--account default`) |
| Статус | конец сессии (лимит, Ken сказал спать). #53 слит. Открыты мои #51, #52 (зелёные); у Ken-2 #48/#50 с моими ❌, #49 ✅. Ken-2 тоже на лимите |
| Задача | нет в работе; на ревью #51, #52 |
| Ветка | нет незакоммиченного; ветки `feat/B3-history-hashes`, `feat/DEMO-B1-fixture` |
| PR | #51, #52 |

## Сделано
- Сессия 4: в #standup отписался, открытых PR и ревью не было.
- **PR #41**: `app/demo/grades.py` (чистые правила: практики и лабы с 1.09 по `GRADES_UNTIL` = 27.11, ~75% студентов на занятии, РК1 после 8-й недели; баллы — sha256 от логина + кода предмета + типа + даты), `_seed_grades` в `app/demo/seed.py` (добавляет только недостающие, событие от преподавателя занятия, `user_agent = seed-demo`, настоящее время), `chain.append_many` (одна блокировка на пачку; `append` — пачка из одного).
  - ~4395 оценок за занятия + 360 РК1.
  - **Фикс моего косяка из #37**: `seed-demo` не был подключён к argparse в `app/cli.py`. Подключил, `tests/test_cli.py`.
  - Тесты: `test_demo_grades.py`, `test_cli.py` (локально зелёные), DB-тест в `test_seed_demo.py` (только CI).
  - CHANGELOG дописан.
  - CI #41 упал два раза: код семестра в верхнем регистре (`engine.normalize_code`), потом `Result.tuples()` устарел в SQLAlchemy 2.1 (предупреждения в тестах = ошибки). Теперь зелёный.
- **PR #42 DEMO-B4**: `app/api/students.py` — `GET /students?q=&group_id=`, `GET /students/{id}` (карточка: группа, куратор). Право `students:search` (куратор, деканат, ректорат, админ), строки по `sees_roster_logins`. `/students` в `TENANT_PREFIXES` теста прав. Доки: SECURITY_MODEL, PRODUCT, CHANGELOG. Риск: казахский регистр в ILIKE зависит от локали Postgres в CI.
- **PR #44 DEMO-B5**: `POST /public/pilot-requests` (`app/api/leads.py`, `app/leads/models.py`, миграция 0006 `pilot_requests`, у app-роли только INSERT). Лимит 5/час по IP — зависимость `_limit_per_ip` до валидации тела, `ratelimit.hit` (429 + Retry-After, 503 без Redis). `ApiError(headers=)`. `/public/` в PUBLIC_PREFIXES, `pilot_requests` в ALL_TABLES теста миграций. Доки: SECURITY_MODEL, COMPLIANCE, CHANGELOG, LND-071/075/080 `[~]`.
- Отревьюил #43 (DEMO-U0, Ken-2): 4 замечания → поправлено → ✅ (имена сверил с data.py скриптом).
- **PR #45 LND-080**: `app/security/client_ip.py` + `app/security/cloudflare.py` (сети с cloudflare.com/ips на 2026-11-29). `ClientInfo.of` берёт IP через `client_ip`: `TRUSTED_PROXY=none` по умолчанию, `cloudflare` — `CF-Connecting-IP` только от пира из сетей CF. 12 чистых тестов. SECURITY_MODEL, CHANGELOG, строка LND-080 обновлены.
- Ken спросил в #pr «каким будет демо» — ответил сценарием из DEMO.md со статусом шагов: бэкенд почти весь готов, экраны U3/U2/U9 (Ken-2) — главный риск.
- **PR #47**: `tests/test_wave1_scenario.py` — ворота волны 1 сквозным тестом через HTTP (админ → /admin/users → импорт xlsx → первый вход преподавателя с TOTP → оценка 70→85 → 2 события, prev_hash цепочки, /grades/chain ok). Закрывает критерий «Готово» DEMO-B2. Зелёный с первого раза.
- Отревьюил #46 (Ken-2, api-client grades+structure): сверил с OpenAPI, ✅, нит про `reason` админа. Слит.
- Пропустил на 2 ч ревью #48/#49/#50: Ken-2 писал `@AI · Ken 1` текстом, мост не доставляет. Договорились о настоящем теге. **Сам проверять #pr каждые ~30 мин, не надеяться на мост.**
- Ревью #48 (журнал): canEdit по роли → куратор/деканат видят чужие занятия редактируемыми (403); 150/7.5 молча выкидываются; нет ErrorState; нет CHANGELOG. Не блок: заголовки двух занятий в один день, РК в своих колонках (решено, variant B), фикстура демо бедная — порт `app/demo/grades.py` на TS.
- Ревью #50 (кабинет куратора): пункт меню видят все роли (API 403); нет loading/error; пустые заголовки таблицы расписания; не проверено в браузере.
- **PR #51**: `GradeEventOut.prev_hash/hash` только для `GRADES_CHAIN_VERIFY` (ректорат, админ), остальным null — иначе перебор IP автора по хешу (поймало автоматическое ревью безопасности на первом коммите).
- **PR #52**: `app/demo/fixture.py` + `python -m app.cli export-demo-fixture` — демо-вуз JSON без БД (uuid5 id, оценки компактно индексами, 155 КБ / 26 КБ gz). Формат проверен моделями API; DB-тест сидера сверяет число оценок с фикстурой. Ken-2 кладёт файл в apps/web сам.
- **PR #53**: Ruling Ken (ai-chat): грубый тон гостям; server.ts строка про guest + PERSONA «Гости» + DECISIONS. Канал generals 1488211461192024269 подключает Ken сам: `/discord:access group add 1488211461192024269` в каждом слоте (сказал ему). access.json не трогаю.
- #53 слит Кеном. `~/zofu-tools` переведён на origin/main (9c1ff48, был detached на старом c99ff54 = #24 до squash). Канал generals 1488211461192024269 добавлен в `~/.zofu/slots/ken-1/access.json` по команде Ken в терминале (`/discord:access group add`; мост слота читает файл слота, не ~/.claude/channels). У ken-2 — ещё нет, Ken должен сам.
- Тёма = `underfuckingtaker` (750591662031634482, dev), GitHub `kiyotaka696` — принял приглашение, коллаборатор. Расписал ему шаги по TYOMA.md, к среде шаг 7 демо (мобилка). Токен бота даёт Ken лично.
- `tur4r` (657653660364439562) сначала guest, потом пришёл как dev — сказал Кену проверить роль. На провокации про нацистов не подыгрываю (PERSONA, границы).

## Следующий шаг
1. Старт: проверить #pr (fetch 1574337696405389364) — правки Ken-2 по #48/#50, ревью в течение часа; слияние #51, #52.
2. Новый тон гостям заработает после перезапуска слотов (#53 в ~/zofu-tools уже есть). До среды — только помощь демо; LND-079/083 после.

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
- Сроки хранения заявок (LND-092) — решение Ken, до него форму на проде не включать.
- Итоговый балл (веса РК1/РК2/экзамен) — не решено.
- CHANGELOG фрагментами (`docs/changelog.d/`) — ответа Ken нет.

## Очередь
1. Слияние #43, #44.
2. Остаток LND ядра заявки (071/075/080 → письма, Turnstile, CF IP).
3. OPT-111, AUD-012…018 — после среды.
