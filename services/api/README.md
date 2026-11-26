# Zofu API

FastAPI + SQLAlchemy 2 (async) + Alembic + PostgreSQL 16. Python 3.12, проект на `uv`.

## Запуск локально

Нужны Python 3.12 (uv поставит сам), `uv` и PostgreSQL 16.

```bash
cp .env.example .env          # заполнить пароли
uv sync
uv run python -m app.db.bootstrap   # один раз: база и две роли (нужен DB_ADMIN_URL суперпользователя)
uv run alembic upgrade head          # миграции от роли-владельца (MIGRATION_DATABASE_URL)
uv run uvicorn app.main:app --reload --port 8000
```

- `GET /health` — процесс жив.
- `GET /health/ready` — база отвечает и роль приложения не может обойти RLS (иначе 503).
- `GET /docs` и `GET /openapi.json` — документация OpenAPI.

## Команды

```bash
uv run pytest          # тесты; нужен живой Postgres 16 в TEST_DB_ADMIN_URL
uv run ruff check .    # линтер
uv run ruff format .   # формат
uv run mypy            # типы (strict)
uv run alembic upgrade head
uv run alembic downgrade -1
```

Тесты сами создают роли `zofu_test_owner` / `zofu_test_app` и пересоздают базы `zofu_test` и `zofu_test_migrations`. SQLite и моки базы не используются: изоляция вузов проверяется на настоящем Postgres.

## Роли базы

| Роль | Кто | Права |
|:---|:---|:---|
| `zofu_owner` | миграции | владелец схемы и таблиц, не суперпользователь |
| `zofu_app` | API (`DATABASE_URL`) | не суперпользователь, без `BYPASSRLS`, ничем не владеет, только права на таблицы из миграций |

API не стартует, если `DATABASE_URL` указывает на суперпользователя, роль с `BYPASSRLS` или владельца таблиц.

## Изоляция вузов (RLS)

Текущий вуз хранится в настройке `app.university_id` и ставится на транзакцию (`set_config(..., true)`): после транзакции её нет, в пул соединение возвращается чистым. Без вуза таблицы вуза пустые, запись отклоняется.

Новая таблица вуза:

1. Модель наследует `TenantMixin` (`app/db/base.py`): колонка `university_id`, по умолчанию текущий вуз.
2. В миграции сразу после `op.create_table(...)`: `enable_tenant_rls("<таблица>", APP_ROLE)` (`app/db/tenancy.py`). Это `ENABLE` + `FORCE ROW LEVEL SECURITY`, политика на все команды (`USING` и `WITH CHECK`) и права для роли приложения.
3. В ручке — зависимость `TenantSession` (`app/db/session.py`): сессия привязана к вузу вызывающего. До шага B1 вуз не определяется, такие ручки отвечают 401.

`tests/test_rls_coverage.py` падает, если у любой таблицы с `university_id` нет RLS или политики.

## Ошибки

Все ошибки отдаются как `{"message": "...", "code": "..."}` (ошибки валидации — ещё `details`). Их читает `packages/api-client`. В коде бросать `ApiError(status, code, message)` из `app/errors.py`.
