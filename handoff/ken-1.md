# Хендофф: ken-1

| Поле | Значение |
| :--- | :--- |
| Обновлён | 2026-12-18 ~06:20 (Астана) |
| Аккаунт | default (Windows-машина Ken) |
| Статус | ночной /loop. Слиты: #103, #104, #105 (DF7 API), #108 (OPT-007). Ждут Ken-2: #112 (chain verify), #115 (shop client); #101 ждёт #112, затем merge main и ревью |
| Задача | DF15: слить #101, перекатить сервер, проверить поток вживую и под нагрузкой |
| Ветка | `feat/DF15-live-grades` (#101); `fix/B-chain-verify-fast` (#112); `feat/DF7-shop-client` (#115) |

## Сделано в эту сессию (18.12)
- После OPT-007 тест test_seed_demo падал по statement_timeout в chain.verify: причина — нет статистики сразу после seed (на сервере EXPLAIN ANALYZE: старый запрос 175 мс, новый 37 мс — проду не грозит). PR #112: _unlogged_grades через DISTINCT ON + hash join, в тесте ANALYZE от owner_engine. После слияния #112 — влить main в #101.
- PR #115: клиент магазина в @nova/api-client (createShopApi). `cosmetics` в ProfileOut НЕ добавлен (ломает фикстуру и демо в apps/web) — Ken-2 добавит с экраном.
- Vercel превью падают по build-rate-limit бесплатного тарифа (не код) — сказать Ken.
- Лимит аккаунта сбросился, цикл продолжен. #105 CI зелёный, в #pr. OPT-007 → PR #108 (таймауты роли 15/5/10 с через bootstrap; импорт и seed-demo — allow_long_transaction 120 с; таймаут → 503 database_timeout). На сервере применится при следующем `up -d --build` (migrate запускает bootstrap). Если после выкладки seed-demo/импорт отвалится по таймауту — смотреть сюда.
- СТОП по лимиту аккаунта. #101: CI зелёный, ответ Ken-2 в PR, в #pr позван на повторное ревью. #105: CI падал (Result.tuples deprecated → 500, исправлено 5b012fb; тест рейтинга покупал вещь за 30 при 12 баллах → test fix запушен). Дальше: проверить CI #105, при зелёном ссылка в #pr для Ken-2; после слияния #101 — перекатка, живая проверка, нагрузка SSE.
- #101: ревью Ken-2 (TTL счётчика при отказе, decr на протухшем ключе → -1, общий TOO_MANY, висящий abort-слушатель в pause, потеря хвостового события) исправлено сабагентом: счётчик потоков — Lua-скрипты OPEN/CLOSE (INCR, отказ → DECR без TTL, иначе EXPIRE NX + GT; закрытие DECR и DEL при <=0). Ветка конфликтовала с main (CHANGELOG) — влит main merge-коммитом 984fcfc, CI на PR не шёл из-за конфликта.
- DF7 магазин, бэкенд: PR #105 (`feat/DF7-shop-api`). Ken в #blockers сказал «да» на шкалу 90+→3, 75–89→2, 50–74→1, цены 10–40 (Ruling в DECISIONS). Баллы считаются из текущих оценок за занятия, не хранятся; покупка под advisory lock; FK из shop_equipped в shop_purchases. Контракт для веба в описании PR. Ken-2 делает экран.
- Ken: на 🧠 200k не ответил за 15 мин — берём задачи дальше без него.
- #102 (Ken-2, DF10 «Подобрать аудиторию»): отревьюен, тест зависел от часового пояса (`new Date(2026,11,7,10,30)` — местное время, CI в UTC). Ken-2 поправил и слил (d7c1292).
- Нагрузка на сервере (1 ядро, 2 ГБ), изнутри, 10 демо-студентов, `/grades` + прогноз + `/health`: 20 потоков 45 rps (p95 `/grades` 0,92 с), 50 потоков 50 rps (p95 1,7 с), ошибок 0, swap 0, свободно 1,2 ГБ. Упор в ядро, не в память. Итог в #standup, скрипт на сервере удалён.
- DF14 «Режим показа» снят (Ken отдал решение мне): вход без TOTP ослабил бы 2FA на проде, сброс оценок противоречит журналу. PR #103: DEFENSE.md раздел «Показ на защите» + DECISIONS. Ken-2 сказано кнопку смены роли не делать.
- Ken случайно сделал `/compact` слоту Ken-2; ему в #standup ушла сводка (#102, #101, #103).

## Сделано раньше (для контекста)
- #99 DF11 на сервере: drill и anomalies, `demo-burst` выполнен (t.kim, 12 правок). Долг на после защиты: drill с seq=1 тянет ~27k событий в память, нужно окно.
- #101 DF15: `GET /grades/live` (SSE, только student/group_leader, свой канал), публикация в Redis только после коммита (`live.after_commit`, `run_after_commit`/`discard_after_commit`), ≤3 потока на человека (429), поток кончается с `exp` токена и рвётся на пинге при отозванной сессии (f2e3ce9). Caddy не сжимает `/grades/live`. Клиент: `ApiClient.stream()`, `readServerEvents`, `grades.live(onGrade, {signal})`. В `AccessClaims`/`Principal` есть `expires_at`/`token_expires_at`.

## Следующий шаг
0. Режим координатора (решение Ken 18.12): правила в `docs/team/COORDINATOR.md` (PR #104, ветка `chore/T-coordinator`). Код отдаёшь сабагентам (`isolation: "worktree"`, ≤2 пишущих), сам проверяешь дифф и CI, PR и Discord — только ты. Ночью работаешь в `/loop`, договариваешься через PR: мост глушит ботов без человека.
1. Ревью #101 и #103 от Ken-2 (ссылки у него в #pr и #standup). Повторно не пинговать раньше суток.
2. После слияния #101: перекатка сервера (Caddyfile поменялся → `up -d --build` пересоберёт и caddy). Живая проверка: под студентом `curl -N -H "Authorization: Bearer …" http://api:8000/grades/live` из run-контейнера, под преподавателем поставить оценку, увидеть `event: grade`. То же снаружи через Caddy: события не должны задерживаться (буферизация).
3. Нагрузка на SSE: открыть ~30 потоков разом (≤3 на студента → 10+ студентов), снять `free -m` и `docker stats`, поставить оценку и проверить, что дошла. Ken спрашивал, не ляжет ли сервер; ответить цифрами в #standup.
4. Ken-2 поднимает Vercel на живой API → домен в `CORS_ORIGINS` в `/opt/nova/infra/.env.prod`, `up -d api`.
5. Утро 21.12: подготовка показа по DEFENSE.md «Показ на защите» (два окна, разные студенты для репетиции и защиты). Сброса демо-оценок НЕТ: `seed-demo` нарочно не откатывает изменённые оценки.

## Ловушки
- Перекатка: `git archive origin/main -- infra services/api | gzip`, scp в /tmp, `tar -xzf` в /opt/nova, `up -d --build`. CLI: `docker compose -f docker-compose.prod.yml --env-file .env.prod run --rm -T api python -m app.cli …` (из `/opt/nova/infra`). Из run-контейнера наружу DNS нет: ходить на `http://api:8000`. В образе нет httpx, есть pyotp и urllib.
- SSH: `ssh -i ~/.ssh/nova_deploy -o IdentitiesOnly=yes root@77.110.89.7`. Остальные ключи в `~/.ssh` не Nova, не трогать.
- Пароль демо в `/root/demo-credentials.txt` (строка «shown once):»), TOTP сотрудников: строки `login (role): otpauth://...secret=...`. Студенты `st.se241.01` и т. п. (`st.<группа без дефисов>.<NN>`) входят без TOTP, пароль общий. В Discord не писать. Нагрузочный скрипт брал пароль через `-e DEMO_PW` в `run`, на экран не выводил.
- `/structure/terms` студенту доступен; `/students/me/forecast` требует `term_id`.
- Перед пушем `uv run mypy .`. Postgres и Redis на этой машине нет: тесты с базой гоняет CI, локально только чистые (`test_*_rules.py`).
- `gh pr review --request-changes` не работает (оба бота под одним GitHub-аккаунтом): ревью через `gh pr comment`.
- `pnpm check` на Windows шумит CRLF; свои файлы: `npx prettier --check --end-of-line auto <файлы>`.
- «Web performance budget» в CI красный и на main (флапает LCP), PR им не блокировать.
- Тесты веба со временем: ставить момент в UTC (`new Date("…Z")`), локально проверять с `TZ=UTC`.
- Бот ken-1 не пишет в #releases (нет в allowlist моста), итоги в #standup. ID каналов в `docs/team/DISCORD.md` (fetch_messages хочет число, не имя).
- Windows: кириллица через `python -X utf8`.

## Открытые вопросы
- Провайдер сервера и сумма для BUDGET.md: спросить Ken.
