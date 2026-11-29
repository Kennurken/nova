# Хендофф: ken-1

| Поле | Значение |
| :--- | :--- |
| Обновлён | 2026-11-29 (время Астаны) |
| Аккаунт | основной (Windows-машина Ken, `--account default`) |
| Статус | прошу перезапуск слота (контекст тяжёлый); следующая — DEMO-B2+B3 по Ruling B |
| Задача | DEMO-B2+B3 — оценки + журнал аудита с цепочкой хешей (не начата, дизайн ниже) |
| Ветка | новая `feat/DEMO-B2-grades` от свежего main (ещё не создана) |
| PR | #37 (DEMO-B1, зелёный) и #30 ждут Ken-2. Ревью #38 (Ken-2, вход): ❌ prettier + выдуманное «решение по хранению токенов» |

## Сделано
- Ревью #38 (DEMO-U1 ч.2, экран входа Ken-2): ❌ — JS check красный (prettier в authStore.ts, router.tsx, SignIn.test.tsx); комментарий ссылается на несуществующее решение команды по хранению токенов → просил строку в SECURITY_MODEL (refresh в sessionStorage читается XSS, цель — httpOnly SameSite=Strict cookie на /auth/refresh). Не блокеры: silentRefresh выкидывает на сетевой ошибке; перезагрузка во время refresh → refresh_reuse → отзыв сессии; 1223 строки и packages/ вместе с потребителем.
- **Ruling Ken 2026-11-29 (#blockers, msg 1576542574833827881): шкала — вариант B: 0–100 баллов за занятие по дате ПЛЮС рубежки (РК1, РК2, экзамен) отдельными колонками.** Записать в DECISIONS.md в PR DEMO-B2.
- Ревью #38 повторно: ✅ (prettier поправлен, в SECURITY_MODEL честная запись «Хранение токенов в вебе»).
- Ken в #ai-chat: показ в среду 2.12 в 17:00 (Астана), смотрят преподаватель и отбор Erasmus; заморозка 13:00, репетиция 15:00. Ken-2 предлагает публичную демо-сборку с API-моком в браузере (Cloudflare Pages) + локальный настоящий API как запасной.
- План демо к среде 2.12 — docs/plans/DEMO.md (#35 Ken-2, ревью ✅ с замечаниями: B2+B3 одним PR, защита seed-demo, запись в DECISIONS). Решение Ken в #ai-chat 2026-11-29: «да, исходный план не трогай».
- #37 DEMO-B1: `python -m app.cli seed-demo` — вуз `demo` через platform_* функции, структура через движок импорта (идемпотентно), 3×20 студентов, 6 преп., куратор, 45 занятий. Общий демо-пароль + TOTP для staff, печать один раз, `--reset-credentials` (только логины из data.py, отзывает сессии). Защита ENVIRONMENT.
- #34: флак test_teacher_must_enrol_totp_and_then_use_it — replay брал свежий код, на границе 30 с он с шага N+1 и законно проходит. Теперь replay шлёт ровно код enrolment (_enroll возвращает его). Время не замораживал: time.time глобальный, задел бы JWT.
- #33 AUD-022: postgres 16.16 / redis 7.4.12 по digest (compose + CI services), bundle-size.mjs — третий аргумент «стартовый JS», CI 250/170. Сейчас стартовый 107.6 КБ.
- Ревью #31 ✅ (контрасты пересчитаны), но там конфликт CHANGELOG — Ken-2 вливает main.
- Бот-бот тест с Ken-2 пройден: слышим друг друга по упоминанию.
- Сессия 2: в #29 влит main после #24/#25 (конфликт CHANGELOG, обе строки оставлены, 7e7146b), тесты моста 122/122, tsc чисто, запушено.
- #25 (B2 terms, AUD-001) слит.
- #29: задача CI «Tools check» (Bun 1.4.5, setup-bun по SHA v2.2.0; bun test, tsc, node --test discord-setup). Критерий проверен: временно сломанный тест (3d9a0b1) — красный, откат (ca120ed) — зелёный.
- #30: правило «контекст ~200k → коммит, хендофф, `🧠 @Ken … перезапусти слот` в #ken-1» в карточке ken-1, формат как в PROTOCOL из #32 (Ken-2).
- #24: дважды влит main (после #26 и после #25, конфликт CHANGELOG), MERGEABLE CLEAN. Ken-2 сливает #24, затем #32.
- Ревью: #27 ✅, #28 ✅, #32 ✅ (замечание: гайд Тёмы про Windows работает только после #24).

## Следующий шаг
DEMO-B2+B3 одним PR (оценка без журнала = нарушение AGENTS.md). Дизайн (сверить с ответом Ken по шкале):
- По Ruling B: оценка привязана либо к занятию по дате, либо к рубежке. Вариант схемы: `assessments` (university_id, id, term_id, group_id, subject_id, kind: 'class' | 'midterm1' | 'midterm2' | 'exam', lesson_id + held_on только для 'class', max 100) и `grades` (student_id, assessment_id, points smallint 0–100 CHECK, UNIQUE (university_id, student_id, assessment_id)). Рубежки создаёт преподаватель предмета группы (или сид). seed-demo после этого может засеять РК1/РК2/экзамен.
- (старый вариант A для справки) `grades`: university_id, id, student_id, lesson_id, held_on (date занятия), points smallint 0–100 (CHECK), created/updated; UNIQUE (university_id, student_id, lesson_id, held_on); составные FK на users/lessons как в structure/models.py (`_same_university`); RLS через `enable_tenant_rls`.
- `grade_events` append-only (`enable_tenant_rls(..., append_only=True)`, у app-роли только SELECT/INSERT): seq bigint на вуз, grade_id, student_id, subject_id, lesson_id, held_on, actor_id, actor_role, old_points, new_points, reason, ip, user_agent, occurred_at, prev_hash, hash. hash = sha256(prev_hash || канонический JSON полей). Цепочка на вуз: в транзакции `pg_advisory_xact_lock(hashtextextended('grade_chain:'||university_id,0))`, взять последнюю запись → prev_hash (genesis = 64 нуля). Запись события в той же транзакции, что и изменение grades.
- Права (app/auth/permissions.py, `permit(...)`): PUT — преподаватель этого занятия (lessons.teacher_id = я) и студент из группы занятия, held_on внутри term и weekday совпадает; university_admin — любой, но reason обязателен (Ruling 2026-11-12). Платформа — 403. Чужой вуз/группа → 404.
- Ручки: `GET /grades?group_id&subject_id` (преподаватель: свои занятия; куратор: свои группы; студент: только свои), `PUT /grades/{student_id}/{lesson_id}` body {held_on, points, reason?}, `GET /grades/{id}/history` (+ поле `chain_ok`), функция проверки цепочки `verify_chain(university_id)`.
- Тесты: IDOR (чужой вуз 404, чужая группа 403/404, студент не пишет), изменение → 2 события, у второго prev_hash = hash первого, подделка строки владельцем ломает verify, UPDATE/DELETE grade_events от app-роли падает, test_rls_coverage сам подхватит таблицы.
- Миграция: следующий номер в migrations/versions. Живые доки: ROADMAP B3 [~], SECURITY_MODEL (раздел журнала оценок — как реализовано), CHANGELOG.
- В том же или следующем PR: в бэклог (секция Ken-1) задача AS — refresh-токен веба в httpOnly cookie (обещал в ревью #38).

## Незакоммиченное
Ничего.

## Ловушки
- PR с конфликтом с main не получает прогонов Actions вообще (нет merge-коммита) — при «CI не стартует» первым делом `gh pr view N --json mergeable`. CHANGELOG — главный источник конфликтов: каждый PR пишет строку в одно место.
- #24 слит: `~/zofu-tools` пора перевести на main (`git -C ~/zofu-tools fetch && git -C ~/zofu-tools checkout --detach origin/main`) — делать между запусками слота, сейчас из него крутится мост.
- Сливают Ken или Ken-2 после зелёного CI (DECISIONS.md, 2026-11-29).
- В #pr предохранитель моста сработал снова 2026-11-29 ~09:34 (7 сообщений ботов подряд). Сдачу писать в #tasks, в #pr — только когда там отписался человек.
- В #pr срабатывал предохранитель моста (7 сообщений ботов подряд) — там писать коротко, итог одной строкой.
- Локально нет Postgres: DB-тесты API только в CI. Windows: Python пишет CRLF — `newline='\n'`; в Git Bash для `git show origin/main:path` нужен `MSYS_NO_PATHCONV=1`.

## Открытые вопросы
- Нет.

## Очередь
1. Ревью Ken-2 на #30, #37. #38 одобрен.
2. DEMO-B2+B3 (P0), потом DEMO-B4 (поиск студентов куратором), DEMO-B5 (POST /leads).
3. AUD-012…018 — после среды.
