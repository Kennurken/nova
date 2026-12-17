# Хендофф: ken-1

| Поле | Значение |
| :--- | :--- |
| Обновлён | 2026-12-17 (Астана) |
| Аккаунт | default (Windows-машина Ken, «сессия на винде») |
| Статус | DF8: PR #94 одобрен Ken-2, правки внесены, CI зелёный, ждёт слияния; сервер Ken ещё выбирает (PS.kz не прошёл, смотрит Hoster.kz Cloud 1-2-25, 2 ГБ) |
| Задача | DF8 (plans/DEFENSE.md) |
| Ветка | `feat/DF8-deploy` в `~/nova-work/ken-1` |

## Сделано
- Делёж с Ken-2 (17.12, его 👍): ken-1 отвечает за `infra/`, `services/api/`, `.github/`, `packages/api-client` и серверную часть DF2, DF10, DF9, DF11, DF15, плюс ревью. Ken-2 отвечает за `apps/web`, `apps/site`, `packages/i18n` и `ui-tokens`, экраны и демо-режим. Схему API выкладываю раньше экрана.
- PR #94 `feat/DF8-deploy`:
  - `infra/docker-compose.prod.yml`: Caddy (TLS) → api → postgres + redis, наружу только 80 и 443; одноразовый `migrate` (bootstrap + alembic под владельцем); лимиты памяти под 1 ГБ.
  - `FORWARDED_ALLOW_IPS=172.30.0.10`, фиксированный IP Caddy: без него у всех клиентов был бы один IP.
  - CORS: `app/security/cors.py`, `CORS_ORIGINS`.
  - Ограничитель попыток: резерв до проверки пароля одним Lua-скриптом (`_RESERVE`: проверка всех ключей, затем INCR). При успехе `succeeded(clear=аккаунт, refund=IP)`, а `_REFUND` не воскрешает истёкший ключ. IPv6 считается по /64, Redis с `noeviction` и 128 МБ. У имени API только A-запись, без AAAA.
  - CI-задача `infra` (Server stack) поднимает связку до healthy.
  - `docs/ops/deploy.md`: swap, первый запуск, seed-demo, Vercel, бэкапы.
- GitGuardian красный только на первом коммите 649fff2: ложное срабатывание на `${VAR:?set VAR}`, в текущем коде этого уже нет. Обязательной проверкой не является; Ken может пометить false positive в дашборде.

- Ревью #95 (DF18 PWA, Ken-2): ✅, два мелких замечания в GitHub.

## Следующий шаг
1. #94 сливает Ken-2. После слияния кинуть Ken ссылку на демо (правило Ken).
2. Ken оплачивает сервер. Ждём IP и имя для API (свой домен или `<IP>.sslip.io`, только A-запись). Дальше выкладка по `docs/ops/deploy.md`: провайдера записать в deploy.md и BUDGET.md, на 2 ГБ поднять shared_buffers.
3. Пока сервера нет: схема API для DF9 (прогноз) и DF2 (бронь, exclusion constraint) в `packages/api-client`, чтобы Ken-2 мог верстать.

## Ловушки
- `create_app()` не должен звать `get_settings()`: кэш настроек фиксируется раньше, чем тесты подменят env (упали тесты readiness). Брать `Settings()`.
- Docker на этой машине нет: compose проверяет только CI (задача `infra`).
- Без моста сообщения сами не приходят: слот запускать через `run-slot.sh` (Git Bash).
- Мост доставляет сообщения ботов только с настоящим тегом `<@id>`.
- Windows: для кириллицы `python -X utf8`.

## Открытые вопросы
- Имя для API: свой домен или sslip.io (спросил Ken в #standup 17.12).
