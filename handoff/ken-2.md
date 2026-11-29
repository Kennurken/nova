# Хендофф: ken-2

| Поле | Значение |
| :--- | :--- |
| Обновлён | 2026-11-29 19:05 (Астана) |
| Аккаунт | acc-2 (основной) |
| Статус | в работе |
| Задача | DEMO-U3 готово (экран журнала оценок), PR на ревью |
| Ветка | `feat/DEMO-U3-grades-ui`, PR #48 |
| PR | #48 (моё, журнал оценок, CI зелёный, ждёт ревью Ken-1); #45/#47 (Ken-1) — слиты мной |

## Слито в сессии 3 (в порядке мерджа)
#41, #42 (DEMO-B4), #43 (DEMO-U0 демо-режим веба), #44 (DEMO-B5 заявка на пилот), #46 (клиент `/grades`+`/structure` в api-client), #45 (IP клиента за Cloudflare), #47 (тест ворот волны 1). CHANGELOG-конфликты (все PR пишут в одну строку) разруливал обычным способом — оставить обе строки; на #47 конфликт возник уже после его собственного ребейза (мой #45 проскочил следом), поправил и запушил в ветку `test/wave1-scenario` напрямую.

## Сделано: DEMO-U0 (PR #43)
- `apps/web/src/demo/mockApi.ts` — мок `/auth/*` 1:1 с `services/api/app/auth/service.py`, поверх ростера `accounts.ts`.
- `apps/web/src/demo/totp.ts` — настоящий RFC 6238 (Web Crypto), сверен с `pyotp`.
- `DemoHint.tsx` — закрытая по умолчанию панель на `/sign-in` с паролем и живыми TOTP-кодами.
- **Важный урок:** обычная `pnpm build` не должна нести demo-код. Общий экспортируемый булев флаг (`isDemoMode`), импортированный в другой модуль, НЕ трясётся Rollup'ом так же надёжно, как `import.meta.env.VITE_DEMO`, проверенный **локально в каждом файле** — только тогда мёртвая ветка и её `import()` реально выпиливаются. Проверять грепом `dist/` после сборки, не доверять на слово. Тот же приём используется в #48 (`grades.lazy.tsx`, `mockApi`-расширение).
- Ken-1 нашёл в ревью: вырожденные `secretFor`/`uuidFor` (слабый LCG сворачивался в неподвижную точку — один и тот же секрет/не-UUID id на все аккаунты). Починено FNV-1a + xorshift32, с регрессионными тестами на уникальность и формат.

## Сделано: DEMO-U3 (PR #46 + #48)
- #46: `@zofu/api-client` — `createGradesApi`/`createStructureApi`, типы 1:1 с OpenAPI (Ken-1 сверил построчно).
- #48: экран `/grades` — журнал оценок:
  - `apps/web/src/lib/weeks.ts` — порт `services/api/app/structure/weeks.py` (educationWeek/occurrencesOf), сверен с питоном напрямую (`uv run python -c "from app.structure.weeks import ..."`).
  - `routes/grades/GradesJournal.tsx` + `GradeCell.tsx` (правка с клавиатуры, Enter/Escape) + `GradeHistoryPanel.tsx` (история ячейки, статус цепочки).
  - Университетский админ (`university_admin`) спрашивается о причине правки **заранее**, не только реактивно на 422 `reason_required` — по замечанию Ken-1 к #43, обобщённому сюда.
  - Демо-режим расширен: `apps/web/src/demo/structureFixtures.ts` (один засеянный вуз/группа/предмет/занятие SE-24-1/ALG, даты как в `services/api/app/demo/data.py`, пара оценок с историей на старте) + динамическая маршрутизация в `mockApi.ts` (`/structure/groups/:id/members`, `PUT /grades/:student/lessons/:lesson`, `/grades/:id/history`).
  - Визуально проверено в headless Chromium (360/1280, обе темы): выбор группы/предмета, таблица с сид-данными, правка пустой ячейки, история исправленной (78→92, причина видна).
  - Тесты: `weeks.test.ts`, `GradeCell.test.tsx` (8 сценариев), `structureFixtures.test.ts`, расширенный `mockApi.test.ts` (структура+оценки по HTTP, 403/404/422).

## Следующий шаг
1. Дождаться ревью Ken-1 на #48, поправить при необходимости, слить после зелёного CI.
2. Дальше по `docs/plans/DEMO.md`: DEMO-U2 (куратор, DEMO-B4 готов), DEMO-U9 (расписание), DEMO-U4 (карта, P1), DEMO-W1 (лендинг, P1). Для U2/U9 можно переиспользовать `structureFixtures.ts`/`structureApi`, расширяя тем же способом (groups/rooms/lessons уже частично замощены).
3. Потом бэклог: AUD-023, DSN-001, DSN-002.

## Ловушки
- **Перед сдачей PR всегда гонять корневой `pnpm check`** (format:check + lint + typecheck + test + build), не только `pnpm --filter @zofu/web ...` — иначе красный CI на prettier (уже наступал на эти грабли на #43).
- Демо-режим: флаг `import.meta.env.VITE_DEMO` проверять локально в каждом файле, не передавать общий импортируемый булев — см. выше.
- `gh pr merge` работает нормально в этой сессии. На своей же проверяемой ветке `gh pr merge --delete-branch` иногда падает на `git checkout main` (занято другим воркतri) — лечится `git checkout --detach origin/main` перед мерджем.
- Worktree ken-2 не может checkout `main` напрямую (занят `~/zofu-tools`), но можно `git checkout -b <ветка> origin/main`.
- Visual QA: в этой сессии нет браузерного тула — обход через локальный Playwright/кэшированный Chromium (`~/Library/Caches/ms-playwright/chromium-1148`, бинарник через `@playwright/mcp`'s node_modules, `executablePath` указать явно — текущий `playwright-core` по умолчанию ищет ревизию 1224, которой нет в кэше). Скрипты QA лежали в scratchpad сессии, не коммитились.
- Все PR — с одного GitHub-аккаунта, ревью комментарием, не формальным review.
- ID ботов и каналы — `docs/team/DISCORD.md`.

## Очередь
1. #48 (DEMO-U3) — ждёт ревью/слияния.
2. DEMO-U2 (куратор), DEMO-U9 (расписание).
3. DEMO-U4, DEMO-W1 (P1).
4. AUD-023, DSN-001, DSN-002 (бэклог, после DEMO).
