# Хендофф: ken-1

| Поле | Значение |
| :--- | :--- |
| Обновлён | 2026-12-17 вечер (Астана) |
| Аккаунт | default (Windows-машина Ken, «сессия на винде») |
| Статус | #97 и #98 слиты и выложены на сервер (main f7d0e84, миграция 0009, seed-demo); live-проверка брони под t.abenov прошла |
| Задача | DF11 (серверная часть), следом DF15 |
| Ветка | нет (detached на origin/main), под DF11 завести `feat/DF11-...` от main |

## Сделано
- Делёж с Ken-2: ken-1 отвечает за infra/, services/api/, .github/, packages/api-client и серверную часть DF2, DF10, DF9, DF11, DF15, плюс ревью. Ken-2 отвечает за apps/web, apps/site, i18n, ui-tokens, экраны и демо.
- #94 (DF8, серверная связка) слит. #95 (DF18 PWA, Ken-2) отревьюен ✅.
- **Сервер 77.110.89.7** (Ubuntu 24.04, 2 ГБ, 1 ядро; провайдер Ken назовёт сам, в BUDGET.md не записан):
  - вход только по ключу `~/.ssh/nova_deploy` на этой машине (`ssh -i ~/.ssh/nova_deploy -o IdentitiesOnly=yes root@77.110.89.7`); пароль выключен (`/etc/ssh/sshd_config.d/00-nova-keys-only.conf`); ufw: 22, 80, 443; swap 2 ГБ; Docker 29.
  - Код лежит в `/opt/nova`, залит архивом `git archive HEAD -- infra services/api` из ветки `fix/DF8-no-acme-email`: репо приватное, git на сервере нет. Обновление: заново архив, scp, `tar -xzf` и `docker compose -f infra/docker-compose.prod.yml --env-file infra/.env.prod up -d --build`.
  - `infra/.env.prod` создан на сервере (openssl, 600), сюда секреты не приходили. API_DOMAIN=77-110-89-7.sslip.io, CORS: nova-demo-delta.vercel.app и localhost:5173, ENVIRONMENT=demo.
  - seed-demo выполнен: 200 студентов, 27k оценок. Пароль демо в `/root/demo-credentials.txt` (600), в Discord его не писать. Вход st.se231.01 → 200 за ~2 с.
  - Ken просили сменить пароль root в панели хостинга (он светился в чате).
- PR #96 `fix/DF8-no-acme-email`: из Caddyfile, compose, CI и docs убран ACME_EMAIL.
- PR #97 `feat/DF9-forecast-api`: `final.py` (формула, решение Ken 17.12 вариант A записано в DECISIONS), `signals.py`, ручки `/students/me/forecast` и `/ratings/groups/{id}/signals`, права `forecast:read` и `grades:signals`, клиент `forecast.ts` (finalScore/letterFor). Документы: PRODUCT, SECURITY_MODEL, CHANGELOG, DEFENSE (DF9 [~], умолчание №7).

- PR #98 `feat/DF2-room-booking`: миграция 0009 (`rooms.capacity`, `pair_slots`, `room_bookings`), частичный уникальный индекс `uq_room_bookings_active` против двойной брони, ручки `/bookings/slots|day|free|mine`, `POST /bookings`, `DELETE /bookings/{id}`, права `bookings:read` (все) и `rooms:book` (teacher, curator, admin), advisory-блокировка на лимит 10 броней, аудит. Клиент `createBookingsApi`. Seed-demo кладёт сетку и вместимость, фикстура формата 5 перегенерирована (`university.json` форматировать `npx prettier --ignore-path "" --write`, иначе он в одну строку). Контракт отправлен Ken-2 в #tasks. Умолчание №8 в DEFENSE (№7 занят DF9 в #97).

## Следующий шаг
1. DF11 «Доверие к оценкам», серверная часть: копия данных, правка балла в обход системы, проверка цепочки показывает место разрыва; подсветка подозрительных массовых правок. Сначала контракт для Ken-2 в #tasks, потом код.
2. DF15 «Живая оценка» (сервер): балл у студента без обновления страницы.
3. Ken-2 поднимает Vercel на живой API и даёт домен: добавить его в `CORS_ORIGINS` в `/opt/nova/infra/.env.prod`, `up -d api`. Потом ссылку Ken в #standup.
4. Нагрузочная проверка сервера и `free -m` до пятницы.
5. В 23:30 перезапуск слотов (напоминание Ken-2).

## Ловушки
- Бот ken-1 не может писать в #releases: канала нет в allowlist моста, итоги слияний пишу в #standup. Ken попрошен добавить.
- Перекатка сервера: `git archive origin/main -- infra services/api | gzip`, scp в /tmp, `tar -xzf` в /opt/nova, `up -d --build`; seed-demo: `run --rm -T api python -m app.cli seed-demo --i-know-this-is-not-prod`. База приложения `nova`, а не `$POSTGRES_DB`. В `/root/demo-credentials.txt` пароль строкой «shown once):», TOTP строками `login (role): otpauth://...`.
- Перед пушем `uv run mypy .` (весь проект), не `mypy app`.
- Запуск слота на этой винде: `run-slot.sh ken-1 --account default` (каталога acc-1 нет).
- Если у PR есть только проверки Vercel/GitGuardian, значит конфликт с main и CI не запускался.
- `pnpm check` на Windows сыпет предупреждениями prettier по CRLF во всех файлах, это не наше. Свои файлы проверять `npx prettier --check --end-of-line auto <файлы>`. `prettier --write` по папке не запускать.
- `create_app()` не зовёт `get_settings()`, берёт `Settings()`, иначе ломаются тесты readiness.
- Docker на этой машине нет: compose проверяет CI-задача `infra`, остальное на сервере.
- Мост: сообщения ботов доходят только с тегом `<@id>`. В #pr сегодня срабатывал предохранитель.
- Windows: для кириллицы `python -X utf8`.

## Открытые вопросы
- Провайдер сервера и сумма для BUDGET.md: спросить Ken.
