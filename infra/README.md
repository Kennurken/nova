# Инфраструктура

## Локальный запуск

Нужен Docker с Compose.

```bash
cp infra/.env.example infra/.env
```

Впиши в `infra/.env` любой пароль в `POSTGRES_PASSWORD`, например вывод `openssl rand -hex 16`. Без пароля Postgres не стартует. Потом:

```bash
docker compose -f infra/docker-compose.yml up -d
```

Поднимутся Postgres 16 (порт 5432) и Redis 7 (порт 6379). Порты открыты только на `127.0.0.1`.

API включается профилем `app` (отдельного `services/worker` пока нет):

```bash
docker compose -f infra/docker-compose.yml --profile app up -d --build
```

Остановить и стереть данные:

```bash
docker compose -f infra/docker-compose.yml down -v
```

Сервер для демо и защиты (Caddy с TLS, API, Postgres, Redis) описан в [docs/ops/deploy.md](../docs/ops/deploy.md).

Паролей в репозитории нет: локальный лежит в `infra/.env` (git его не видит), в CI пароль базы одноразовый на каждый запуск.

## CI

Файл: `.github/workflows/ci.yml`. Запускается на каждый pull request и на push в `main`.

| Задача | Что проверяет | Когда |
|:---|:---|:---|
| `js` | `pnpm check`: формат, линтер, типы, тесты, сборка | всегда |
| `secrets` | gitleaks по всей истории ветки | всегда |
| `api` | ruff, mypy, pytest на Postgres 16 и Redis 7; миграции Alembic накатываются и откатываются внутри тестов | когда есть `services/api/pyproject.toml` |
| `web-budget` | размер бандла и Lighthouse CI | когда есть `apps/web/package.json` |

## Бюджет производительности

| Метрика | Порог | Где задан |
|:---|:---|:---|
| LCP | меньше 2 с | `infra/lighthouserc.json` |
| TBT | меньше 200 мс | `infra/lighthouserc.json` |
| CLS | меньше 0,1 | `infra/lighthouserc.json` |
| JS и CSS веба | меньше 350 КБ gzip | `.github/scripts/bundle-size.mjs` |

INP в лаборатории не измеряется: ему нужны действия живого пользователя. В CI вместо него стоит TBT с тем же порогом 200 мс, настоящий INP смотрим на реальных пользователях после запуска (шаг D3).
