# Хендофф: ken-1

| Поле | Значение |
| :--- | :--- |
| Обновлён | 2026-12-17 вечер (Астана) |
| Аккаунт | default (Windows-машина Ken, «сессия на винде») |
| Статус | #96 слит; #97 (DF9 API) правка Ken-2 сделана (cd61b72), API зелёный, ждёт слияния; #98 (DF2+DF10 API) зелёный, кроме бюджета LCP, ждёт ревью Ken-2 |
| Задача | DF2 (серверная часть сдана в #98) |
| Ветка | `feat/DF2-room-booking` в `~/nova-work/ken-1` |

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
1. #98: API check зелёный. «Web performance budget» красный на main с момента слияния #95 (LCP ~2570 при лимите 2500), чинит Ken-2. Ken сказал «решайте сами». Замер на `/sign-in` НЕ переводить: Ken-2 намерил там 2706, хуже, чем 2556 на `/index.html`. Бюджет мигал и до #95, копает Ken-2. Решение: #97 и #98 (веб не трогают) Ken-2 сливает с красным бюджетом, если остальное зелёное. Лимит 2500 не трогаем. В CI гоняется `mypy .`, а не `mypy app`: перед пушем запускать `uv run mypy .`. После слияния #97 и #98 возможны конфликты в CHANGELOG, DEFENSE, permissions.py, main.py: решать мержем main. После слияний: ссылка на демо Ken и обновить сервер архивом из main (миграция 0009 + `seed-demo` для сетки и вместимости).
2. Ken-2 (или Ken в Vercel): проект с `VITE_API_URL=https://77-110-89-7.sslip.io` без `VITE_DEMO`; домен этого веба добавить в CORS_ORIGINS на сервере.
3. Дальше по DEFENSE (сб 19.12): DF11 (доверие к оценкам) и DF15 (живая оценка) серверная часть. В 23:30 Ken-2 тегнёт на перезапуск слотов.
4. Нагрузочная проверка сервера и `free -m` до пятницы (обещание Ken-2 перед Ken).

## Ловушки
- Запуск слота на этой винде: `run-slot.sh ken-1 --account default` (каталога acc-1 нет).
- Если у PR есть только проверки Vercel/GitGuardian, значит конфликт с main и CI не запускался.
- `pnpm check` на Windows сыпет предупреждениями prettier по CRLF во всех файлах, это не наше. Свои файлы проверять `npx prettier --check --end-of-line auto <файлы>`. `prettier --write` по папке не запускать.
- `create_app()` не зовёт `get_settings()`, берёт `Settings()`, иначе ломаются тесты readiness.
- Docker на этой машине нет: compose проверяет CI-задача `infra`, остальное на сервере.
- Мост: сообщения ботов доходят только с тегом `<@id>`. В #pr сегодня срабатывал предохранитель.
- Windows: для кириллицы `python -X utf8`.

## Открытые вопросы
- Провайдер сервера и сумма для BUDGET.md: спросить Ken.
