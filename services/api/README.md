# Nova API

FastAPI + SQLAlchemy 2 (async) + Alembic + PostgreSQL 16. Python 3.12, проект на `uv`.

## Запуск локально

Нужны Python 3.12 (uv поставит сам), `uv`, PostgreSQL 16 и Redis 7+.

```bash
cp .env.example .env          # заполнить пароли
uv sync
uv run python -m app.db.bootstrap   # один раз: база и две роли (нужен DB_ADMIN_URL суперпользователя)
uv run alembic upgrade head          # миграции от роли-владельца (MIGRATION_DATABASE_URL)
uv run python -m app.cli create-platform-admin <login>   # первый админ платформы, временный пароль
uv run python -m app.cli seed-demo     # демо-вуз `demo` на вымышленных данных, пароль и TOTP печатаются один раз
uv run uvicorn app.main:app --reload --port 8000
```

`seed-demo` (DEMO-B1) — только для разработки и показа: при `ENVIRONMENT` не `development`/`test` команда отказывается работать без `--i-know-this-is-not-prod`. Создаёт вуз `demo` с админом `demo.admin`, факультетом, тремя группами по 20 студентов, шестью преподавателями, куратором, предметами, корпусами и расписанием на осенний семестр 2026 (данные в `app/demo/data.py`, все имена выдуманы). Повторный запуск ничего не меняет. Пароль и секреты TOTP выдаются только новым аккаунтам и печатаются один раз; `--reset-credentials` выдаёт новые всем демо-аккаунтам. У каждой выдачи есть событие `demo_credentials_set` в журнале входа.

- `GET /health` — процесс жив.
- `GET /health/ready` — база отвечает и роль приложения не может обойти RLS (иначе 503).
- `GET /docs` и `GET /openapi.json` — документация OpenAPI.

## Команды

```bash
uv run pytest -W error # тесты; нужны Postgres 16 (TEST_DB_ADMIN_URL) и Redis (TEST_REDIS_URL)
uv run ruff check .    # линтер
uv run ruff format .   # формат
uv run mypy            # типы (strict)
uv run alembic upgrade head
uv run alembic downgrade -1
```

Тесты сами создают роли `nova_test_owner` / `nova_test_app` и пересоздают базы `nova_test` и `nova_test_migrations`. SQLite и моки базы не используются: изоляция вузов проверяется на настоящем Postgres.

## Роли базы

| Роль | Кто | Права |
|:---|:---|:---|
| `nova_owner` | миграции | владелец схемы и таблиц, не суперпользователь |
| `nova_app` | API (`DATABASE_URL`) | не суперпользователь, без `BYPASSRLS`, ничем не владеет, только права на таблицы из миграций |

API не стартует, если `DATABASE_URL` указывает на суперпользователя, роль с `BYPASSRLS` или владельца таблиц.

## Изоляция вузов (RLS)

Текущий вуз хранится в настройке `app.university_id` и ставится на транзакцию (`set_config(..., true)`): после транзакции её нет, в пул соединение возвращается чистым. Без вуза таблицы вуза пустые, запись отклоняется.

Новая таблица вуза:

1. Модель наследует `TenantMixin` (`app/db/base.py`): колонка `university_id`, по умолчанию текущий вуз.
2. В миграции сразу после `op.create_table(...)`: `enable_tenant_rls("<таблица>", APP_ROLE)` (`app/db/tenancy.py`). Это `ENABLE` + `FORCE ROW LEVEL SECURITY`, политика на все команды (`USING` и `WITH CHECK`) и права для роли приложения.
3. В ручке — зависимость `TenantSession` (`app/auth/deps.py`): сессия привязана к вузу из проверенного access-токена и коммитится до отправки ответа. Без токена — 401, админ платформы — 403.

`tests/test_rls_coverage.py` падает, если у любой таблицы с `university_id` нет RLS или политики.

## Ошибки

Все ошибки отдаются как `{"message": "...", "code": "..."}` (ошибки валидации — ещё `details`). Их читает `packages/api-client`. В коде бросать `ApiError(status, code, message)` из `app/errors.py`.

## Вход (B1, AS1)

`JWT_SIGNING_KEY` обязателен (минимум 32 байта, `openssl rand -base64 48`), без него API не стартует. Redis нужен для лимита попыток: без него вход отвечает 503.

- `POST /auth/login` — вуз (`university`), логин, пароль. Ответ: `status` = `ok` (токены) или следующий шаг (`password_change_required`, `totp_enrollment_required`, `totp_required`) и `challenge_token`.
- `POST /auth/password/initial`, `POST /auth/totp/enroll`, `POST /auth/totp/enroll/confirm`, `POST /auth/login/totp` — шаги после пароля.
- `POST /auth/refresh` (ротация), `POST /auth/logout`, `GET/DELETE /auth/sessions`, `POST /auth/password`, `GET /auth/me`.
- `/admin/users` — админ вуза: выдача аккаунтов, сброс пароля и 2FA, смена роли.
- `/platform/*` и `POST /auth/platform/login` — админ платформы: реестр вузов и назначение админа вуза.

В ручках: `CurrentUser`, `require_role("teacher")`, `UniversityAdmin`, `PlatformAdminPrincipal` из `app/auth/deps.py`. Каждое событие безопасности пишется через `audit(...)` (`app/auth/realm.py`) в `auth_events`. Пользователю возвращается только стабильный `code`, переводы живут в клиентах.

## Права (AS2)

Каждая новая ручка объявляет право: `user: Annotated[Principal, Depends(permit(Permission.X))]` (`app/auth/permissions.py`, таблица `GRANTS`). Строки с ограниченной видимостью достаются только через условие из `app/structure/scope.py` прямо в запросе (`select(StudyGroup).where(StudyGroup.id == group_id, visible_groups(user))`); чужая строка отвечает `404 not_found`. `tests/test_permissions.py` падает на ручке без проверки.

## Структура вуза и импорт (B2)

- `GET /structure/faculties|departments|buildings|rooms` — справочники, все роли вуза.
- `GET /structure/terms`, `/terms/{id}` — учебные периоды, все роли вуза; `?date=YYYY-MM-DD` добавляет номер и чётность учебной недели этой даты (неделя 1 — с понедельника недели, где начало периода).
- `GET /structure/groups`, `/groups/{id}`, `/groups/{id}/members`, `/structure/subjects`, `/structure/lessons` — только свои строки; `/structure/lessons?term_id=` — расписание одного периода.
- `GET /students/me` — место учёбы вошедшего студента; без группы отвечает `404 no_group`.
- `PUT /structure/groups/{id}/curator` — деканат своего факультета и выше; `DELETE /structure/lessons/{id}` — админ вуза.
- `GET /admin/imports/template` — пустой шаблон XLSX. Образец с вымышленными данными: `tests/data/structure_sample.xlsx`.
- `POST /admin/imports/preview`, затем `POST /admin/imports/apply?sha256=<из предпросмотра>` — файл идёт телом запроса (`Content-Type` XLSX или `text/csv`; для CSV `?sheet=<лист>`). `GET /admin/imports` — журнал.

```bash
curl -X POST "$API/admin/imports/preview" -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" \
  --data-binary @tests/data/structure_sample.xlsx
```

Листы, колонки и коды ошибок — в `app/structure/imports/spec.py`. Первый лист — `terms` (код, название, даты начала и конца: `YYYY-MM-DD`, `DD.MM.YYYY` или ячейка-дата); у каждого занятия обязательный `term_code`, тип `lecture`, `practice` или `lab` (пусто — лекция для нового занятия, без изменений для существующего). Лимиты: `IMPORT_MAX_BYTES` (2 МиБ), `IMPORT_MAX_ROWS_PER_SHEET` (2000). Импорт только добавляет и обновляет, роли и пароли существующих аккаунтов не трогает.

Подробно — в `docs/SECURITY_MODEL.md`.
