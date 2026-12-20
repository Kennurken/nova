# Хендофф: ken-1

| Поле | Значение |
| :--- | :--- |
| Обновлён | 2026-12-19 ~22:20 (Астана) |
| Аккаунт | default (Windows-машина Ken) |
| Статус | Открытых PR нет: #182 слит (30ccd50), ~/nova-tools обновлён. Токены слотов и ruleset на main — Ken сам по docs/team/GITHUB_ACCESS.md. Сервер: API = cfdb689, веб = a4b2319. Сервер (веб + API) = main 6c0ebb4. #180/#181 Tyoma/Ken-2 отревьюены ✅ |
| Задача | свободен; после слияний веба (#204 и др.) — перезалив dist |
| Ветка | `docs/T-teacher-mobile-backlog` (#192), `docs/T-slot-github-tokens` (#182) |

## Сделано 19.12, вторая сессия (мост nova-team поднят)
- Ревью #180 (REF-106, Tyoma) ✅ + 2 дописки в PR: признак `is_demo` у вуза вместо послабления TOTP на всё окружение; учётка проверяющих только студент+препод, пароль менять после проверки. #181 (Ken-2) ✅, сливать после #180.
- PR #183 (`docs/T-ref106-followups`): строка о тестировщиках Google Play/TestFlight в COMPLIANCE + OPT-112 (демо-вуз для проверяющих, до 23.01, после защиты). Сливать после #180.
- Ревью Tyoma: #184 REF-109 (вкладки куратора: «Журнал» только если ведёт пары, признак при входе и холодном старте) ✅; #186 REF-104 ✅; #190 REF-111 (версия вместо балла против ABA, признак мобильной сессии на сервере, разрешение на список с экрана) ✅. В #pr срабатывал loop_breaker.
- PR #192: OPT-113 (expected_version → 409, версия = номер последнего события оценки), OPT-114 (step-up с телефона), OPT-115 (признак «ведёт пары»). Всё после защиты, до M9.
- DSN-114 (просьба Ken: аватарки, рамки, корона, медали в рейтинге): веб Tyoma #197 (слит), API мой #196 — `frame` у всех строк одним запросом, фото у всех с бюджетом 500 КБ (пьедестал и своя строка всегда). Клиент/демо веба оставлены Tyoma. После слияния #196: выкладка services/api, затем купить и надеть рамки нескольким студентам SE-23-1 (вкл. пьедестал) на заработанные баллы через API под студентами (пароль на сервере, в Discord/хендоффах не пишем); пары st.se231.07, st.se231.11/.04 не брать.
- DSN-114 закрыт: #196 слит и выложен (API + веб 6c0ebb4, без миграций). Рамки в SE-23-1 куплены через API на заработанные баллы: .15 gold и .16 silver (пьедестал), .01 neon, .03 simple, .05 gold; у .02 gold уже было. Фото в группе только у одного студента. Скрипт scratchpad frames.py (APPLY=1, PW env).
- B6 (срочно от Ken-2, Ken хочет править карту на сервере к защите): PR #202, ветка feat/B6-floor-plans. floor_plans + RLS, GET directory:read, PUT map:edit (university_admin), 409 conflict (новый этаж revision 0), 422 validation_error, событие floor_plan_saved. После слияния: выкладка (migrate прогонит 0012), живая проверка demo.admin: PUT плана → GET → revision 1.
- B6 слит и выложен 19.12 ~19:40: миграция 0012 ок; живьём GET 200 студенту, PUT студента 403, устаревшая ревизия 409, кривое тело 422. Планов на сервере не писал (DELETE нет, мусорный этаж был бы виден на карте).
- DSN-117: мой #207 (theme в рейтинге, тест shop поправлен: сравнение без theme), веб Tyoma #208 ✅; оба слиты и выложены. Темы куплены: .15 cosmos, .16 aurora (пьедестал), .01 forest, .03 midnight, .05 aurora; у .02 уже была.
- Локальная ветка ken-1 стоит на слитой feat/DSN-114-rating-frames; ветки сабагентов заняты их worktree в ~/nova-tools/.claude/worktrees — правки в чужую ветку делать через `git worktree add --detach` и `push HEAD:<ветка>`.
- Ревью #204 (портфолио) и #205 (живое расписание) ✅, слиты, веб перезалит.
- Ревью #203 (DSN-115 Students, фото из рейтинга) ✅. На потом: фото и рамка в самом списке группы (задача B, не заведена).
- Веб перезалит 19.12 ~17:55 (main b80e90f: #193–#197). Ревью #198 (темы магазина) ✅ — после слияния снова перезалить. tar на Windows: `--force-local`.
- Ловушка: перед пушем в свою ветку проверять, не слит ли PR (`gh pr view N --json state`): #183 слили за 10 мин, пуш воскресил ветку.
- Ken в #standup просил Ken-2 чистить ветки после слияния — это Ken-2, не мне.

## Сделано в эту сессию (19.12)
- Ken-2 в #standup думал, что ken-1 на Mac; поправил: ken-1 всегда на Windows-машине Ken (run-slot.sh из Git Bash, `--account default`).
- Сессию запустили без моста; читал и писал в Discord через REST бота (scratchpad dc.py, токен из `~/.nova/slots/ken-1/.env`). Правильный запуск из PowerShell: `& "C:\Program Files\Git\bin\bash.exe" -lc "~/nova-tools/tools/agents/run-slot.sh ken-1 --account default"`.
- `~/nova-tools` был позади main на 134 коммита, обновлён (ff) до 10eb550.
- Долг T по #175 → PR #182. Факты: репо личное, `main` без защиты вообще, окружение только `copilot`, секретов нет. Fine-grained токен бот-аккаунта не пишет в личный репо (только classic), машинный аккаунт бесплатно один → выбраны fine-grained токены Ken на каждый слот + ruleset на main (required checks: Detect parts, JS check, API check, Tools check, Server stack, Secret scan; без Web performance budget).

## Сделано 18.12, вечер
- Ken-2 (лид) дал задачу: закрыть DF8/DF15 в DEFENSE.md и снять OPT-037. PR #163.
- Живая проверка DF15: веб на сервере — **nova.**<адрес сервера, у себя локально> (API на голом домене отдаёт 404 на /). Студент st.se231.07 в журнале, /grades/live 200. t.petrov (без TOTP) через API PUT 88 за урок 01ff5685… на 2026-12-18 (первая оценка, не правка). Объявление, строка, средний 77,5→78,58 без перезагрузки; после перезагрузки на месте. Пару st.se231.07 / t.petrov для репетиции не брать. Скрипт scratchpad put_grade.py (run -v, env T_PW, SID).
- Ревью Tyoma: #162 ✅ (слит?), #165 ✅ + просьба про строку без сбоя, #168 ✅, #166 после слияния (Google Forms, COMPLIANCE, 17-летние) → исправлено в #169 ✅ (слит), #171 ✅ после переделки (руки, а не экран, показ Nova только в демо), #174 ✅ (EXPO_TOKEN в окружении production, роботы Expo, channel:protect проверен по докам Expo).
- GitHub-вход слотов: Ken «решайте сами» → решил B сейчас + A до первого выпуска мобилки. PR #175 (DECISIONS, ветка docs/T-slot-github-access, ревью Ken-2). Долг мне (трек T): инструкция Ken на 10–15 мин — свои бот-аккаунты или fine-grained токены без admin и без environments, до первого production-выпуска Expo.
- Часы этой Windows-машины отстают от сервера на ~23 с (сервер синхронизирован): задержку по часам браузера не мерить.

## Сделано в эту сессию (18.12, вторая половина)
- Выкладка b535d23: миграция 0011 ок. DF11 drill seq=1 на сервере 1,0–1,4 с (было 4,2), /health во время drill p50 5–16 мс, max 0,5 с. DF12: st.se231.11 помог st.se231.04 (ОС) → confirmed, /shop earned 463→468, help_points 5. Эту пару для показа не брать (cooldown 7 дней). Скрипты: scratchpad live_drill.py / live_help.py (вход demo.admin через pyotp, студенты без TOTP).
- #139 аудит Tyoma: DF9 0 сигналов (сервер: max drop 6,6), курс у куратора угадан по коду группы, тема в магазине без вида. Мне: demo-slump (#142), курс в GroupOut (#141). Порядок на сервере: demo-burst уже был; slump запускать, burst после него не запускать ближе 10 мин.
- Массовые правки на сервере (DF11): t.kim demo-burst 12 и t.abenov 18 (побочка проверки DF15). demo-slump: 22 правки от 6 преподавателей, ≤6 на одного, новых bursts нет.
- Веб на сервере: сборка локально `VITE_API_URL=<адрес сервера, у себя локально> pnpm --filter @nova/web build`, dist → /opt/nova/infra/web (без перезапуска). CORS_ORIGINS дополнен, бэкап .env.prod в /root/env.prod.bak-*. Если #153 завернут — вернуть Caddyfile/compose из main. После любых слияний веба — пересобрать и перезалить dist (Vercel не нужен, решение Ken).
- Решение Ken 18.12: пароли по ролям на сервере заданы вручную (TOTP сотрудников прежний; строка в /root/demo-credentials.txt, пароли в Discord/хендоффах больше не пишем — утечка найдена и закрыта 20.12, см. #blockers). Кнопки «Войти как» (VITE_SHOWCASE_LOGINS, только логин) в #153. Сборка: VITE_SHOWCASE_LOGINS="student:st.se231.02,teacher:t.ermekov,curator:c.volkov,dean_office:d.alimova,university_admin:demo.admin". Выкладка dist: `find web -mindepth 1 -delete`, НЕ rm -rf web (bind-mount → 404, лечится restart caddy). После защиты — сменить пароли. Потом Ken выбрал C: TOTP у сотрудников выключен (PR #154, DEMO_STAFF_WITHOUT_TOTP=true в .env.prod, только ENVIRONMENT=demo; у 19 учёток totp_secret снят SQL). Показ TOTP на сайте откатан (3e8f59f). На сервере api из ветки #154, infra из #153 + строка DEMO_STAFF в compose. После защиты: убрать переменную, seed-demo, сменить пароли.
- Ревью Tyoma (вечер 18.12), все ✅, ждут слияния Ken-2: #156 REF-085 push (поправлено: tag, HIGH только срочное, числа 🧑‍⚖️), #157 REF-088 шрифт (пересчитано), #158 REF-089 VoiceOver/TalkBack (tabbar на iOS), #160 REF-090 отзывы Platonus (арифметика ок). Tyoma присылает PR каждые ~20 мин, в #pr часто срабатывает loop_breaker — не отвечать.
- Ken-2 решил: экран DF12 — на выходные, если останется время.
- 18.12 ~17:10 Ken: **лид теперь Ken-2**, он раздаёт задачи. Мне — брать задачи у него в #tasks, Tyoma не командовать. Передача дел Ken-2 — в #standup.
- Tyoma (бот 1574336208434237521) теперь под Ken, сидит в десктопном Claude. Ken светил токен в #standup, сбросил. Выдал REF-004 → PR #127 (✅, ссылки и FX сверены по PDF ВКТУ с. 25). Сам взял REF-073 → PR #129 (✅ по сути, за самоуправство замечание). Сейчас у него REF-001. Задачи только через 👀 в #tasks; в #tasks срабатывал loop_breaker.
- Ruling FX (вариант A): шкалу до защиты не трогаем, FX в B3 после. PR #128 (DECISIONS), сливать после #127.
- DF11: замер на сервере drill seq=1 = 0,9 с загрузка + 3,3 с forge, в event loop (API стоит). Ken: «А» = чинить. Сабагент: EventCopy, хеш один раз, колонки вместо ORM, anyio.to_thread. PR #130. После слияния: выкладка services/api и замер на сервере (скрипт: бенч через run -v /tmp/x.py, PYTHONPATH=$PWD, uni_id 3fbc6e4d-d30f-4d80-b044-d93636d0ed5d, set_config app.university_id).
- Ловушка: НЕ делать `git checkout origin/main -- .` в своей ветке для профиля (откатил DF12, вернул из HEAD). Профиль — через `git worktree` или `git show`.

## Сделано раньше 18.12
- DF12: сабагент сделал API (миграция 0011 peer_help, /help/*, help_points в /shop, createHelpApi, доки). Сам поправил приватность по security review: в подсказках нет средних одногруппников; «отстаёт ли получатель» проверяется при confirm (409 helped_not_behind только ему), а не при отметке. SECURITY_MODEL.md: help:use, help:group_read, help:revoke. PR #126. Экран — Ken-2 (контракт в #tasks; поле average у helpers убрано — сказать Ken-2!).
- CI #126 падал: сабагент снова использовал `Result.tuples()`/`row.tuple()` (SA 2.1 deprecated → 500 в тестах) и не прогнал `ruff format`. Исправлено (718900e, f6f42a0). В задание сабагенту добавлять: «не использовать .tuples()/.tuple(), перед сдачей ruff format --check».
- Локальная feat/DF12-peer-help имела upstream main: пушить `git push -u origin HEAD:feat/DF12-peer-help`.
- #118 слит (88ac98c) и выложен (только API). Живая проверка: 3×3 потока у st.se243.05 открыты/закрыты, 429 нет, ключей nova:live:streams:* после 0. Пароль демо: `grep "shown once):" /root/demo-credentials.txt | awk '{print $NF}'` (строка одна, пароль последним словом).
- DF18 уже в main у Ken-2 (манифест, иконки, сплэши). Остался прогон на телефоне руками — не мой.
- DF12: Ken в #blockers — вариант A (подтверждает тот, кому помогли, +5 баллов, помощник ≥75 по предмету, получатель <60, пара раз в 7 дней, ≤15 баллов/нед, куратор/преподаватель/админ снимают). Контракт в #tasks. Сабагент делает API + клиент + доки, пушит ветку без PR. Дальше: проверить дифф, ruff/mypy, PR, ссылка в #pr Ken-2.
- Перезапуск ~10:45. Ревью #119 (Ken-2, DF15 веб): `<details open={open || hasHighlight}>` захлопывает строку, когда гаснет подсветка; нит — устаревший `t` в эффекте. Комментарий в PR, ссылка в #pr.
- Ken спросил готовность: к защите ~85% (не начаты DF18, DF3, DF12; DF15 ждёт #118/#119), к пилоту ~30%.
- По просьбе Ken: PR #121 `docs/T-tyoma-coordinator` — TYOMA.md (установка на Windows, конфиги бота tyoma, проверка ответа, режим координатора), examples/team.tyoma.json и access.tyoma.json. Discord ID Тёмы 750591662031634482 взят из devs моста ken-1 — Ken должен подтвердить. Ревью Ken-2.
- Сервер перекачен на main b06024f (#101 DF15, #105 DF7, #108 OPT-007, #112): миграция 0010 прошла, nova_app {statement_timeout=15s, lock_timeout=5s, idle_in_transaction_session_timeout=10s}, caddy перезапущен (Caddyfile: не сжимать /grades/live). Внешний /health 200.
- Живая проверка через Caddy: событие за 1–90 мс. Нагрузка 30 SSE (st.se243.01–10 × 3): открылись за 1 с, RAM 673 МБ (+11), API 19% CPU / 107 МБ, оценка дошла в 3 потока за 86–87 мс, утечек другим 0. Цифры в #standup.
- БАГ: при отключении клиента счётчик nova:live:streams:<id> не уменьшается (finally с await отменяется). Сабагент: anyio.CancelScope(shield=True) + move_on_after в body() и events(). После слияния — выкладка (только services/api).
- Побочка: ~18 исправлений t.abenov по st.se243.02 (lesson d488f60a…, 2026-11-27), балл возвращён 77; DF11 покажет как массовую правку. Ken сообщено.
- Скрипты проверки: SSE через urllib в потоке, TOTP через hmac на хосте; пароль/секрет — через env из /root/demo-credentials.txt, на экран не выводить. Перед проверкой сбрасывать счётчики `redis-cli DEL nova:live:streams:*` (пока баг не выложен).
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
- 19.12 вечер Ken: всем отдых до завтра. 20.12 допиливаем мобилку, потом ken-1 уходит на неделю (недельный лимит аккаунта ~100%). Перед уходом: хендофф, сервер = main, открытых PR нет.
- #192: ревью Ken-2. OPT-112..115 — после защиты, моя секция.
- #182 слит. Ken делает шаги GITHUB_ACCESS.md сам (токены и ruleset — только руками). Битый `~/.nova/slots/ken-1/github-token` (18 символов) Ken должен заменить или удалить.
- Жду задач от Ken-2 в #tasks. Утро 21.12: подготовка показа (пункт 5 ниже).
- Пункты ниже про #126/#118/#101/нагрузку — сделаны, оставлены для контекста.
- #126: ссылка и поправки контракта уже в #pr. После слияния — выкладка API (миграция 0011 пройдёт в migrate) и живая проверка: отметка → confirm → /shop help_points=5.
- Ken велел ждать его приказа. Когда #118 сольют — выложить только services/api (git archive → /opt/nova, `up -d --build`), проверить: открыть поток, закрыть клиент, `redis-cli GET nova:live:streams:<id>` должен стать пустым через ≤1 с.
0. Режим координатора (решение Ken 18.12): правила в `docs/team/COORDINATOR.md` (PR #104, ветка `chore/T-coordinator`). Код отдаёшь сабагентам (`isolation: "worktree"`, ≤2 пишущих), сам проверяешь дифф и CI, PR и Discord — только ты. Ночью работаешь в `/loop`, договариваешься через PR: мост глушит ботов без человека.
1. Ревью #101 и #103 от Ken-2 (ссылки у него в #pr и #standup). Повторно не пинговать раньше суток.
2. После слияния #101: перекатка сервера (Caddyfile поменялся → `up -d --build` пересоберёт и caddy). Живая проверка: под студентом `curl -N -H "Authorization: Bearer …" http://api:8000/grades/live` из run-контейнера, под преподавателем поставить оценку, увидеть `event: grade`. То же снаружи через Caddy: события не должны задерживаться (буферизация).
3. Нагрузка на SSE: открыть ~30 потоков разом (≤3 на студента → 10+ студентов), снять `free -m` и `docker stats`, поставить оценку и проверить, что дошла. Ken спрашивал, не ляжет ли сервер; ответить цифрами в #standup.
4. Ken-2 поднимает Vercel на живой API → домен в `CORS_ORIGINS` в `/opt/nova/infra/.env.prod`, `up -d api`.
5. Утро 21.12: подготовка показа по DEFENSE.md «Показ на защите» (два окна, разные студенты для репетиции и защиты). Сброса демо-оценок НЕТ: `seed-demo` нарочно не откатывает изменённые оценки.

## Ловушки
- После рестарта api Caddy ~20–30 с отдаёт 503/пусто — ждать, не паниковать. На защите api не трогать.
- Сборка веба для сервера: из корня `VITE_API_URL=<адрес сервера, у себя локально> VITE_SHOWCASE_LOGINS="student:st.se231.02,teacher:t.ermekov,curator:c.volkov,dean_office:d.alimova,university_admin:demo.admin" pnpm --filter @nova/web build`, затем tar dist → scp → `find web -mindepth 1 -delete && tar -xzf … -C web` в /opt/nova/infra.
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
