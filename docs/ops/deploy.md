# Выкладка API на сервер (DF8)

Как поднять API, Postgres и Redis на одном сервере для защиты и демо. Файлы: [infra/docker-compose.prod.yml](../../infra/docker-compose.prod.yml), [infra/Caddyfile](../../infra/Caddyfile), [infra/.env.prod.example](../../infra/.env.prod.example).

Веб остаётся на Vercel и ходит в API по `VITE_API_URL`. Демо-режим (`VITE_DEMO=1`) остаётся запасным: если сервер упал, защита идёт на нём.

## Схема

```
браузер ──https──▶ Caddy :443 ──▶ api :8000 ──▶ postgres :5432
                   (TLS, заголовки)    │
                                       └──────▶ redis :6379
```

- Наружу открыт только Caddy: 80 (выпуск сертификата и редирект) и 443. Postgres, Redis и API сидят во внутренней сети Docker без выхода в интернет.
- `migrate` запускается при каждом `up`. Он создаёт роли `nova_owner` и `nova_app` и базу `nova`, если их нет, и накатывает миграции от владельца. API стартует только после успешного `migrate` и подключается ролью `nova_app`: она не суперпользователь и не обходит RLS. Если подсунуть ей другую роль, API не стартует (`check_database_role`).
- IP клиента API получает из `X-Forwarded-For`, но верит ему только от фиксированного адреса Caddy (`FORWARDED_ALLOW_IPS=172.30.0.10`). Без этого все запросы выглядели бы как запросы с одного адреса, и лимит неудачных входов по IP был бы один на всех.
- CORS открыт только доменам из `CORS_ORIGINS`: только https, без `*`, без cookies. С неверным значением API не стартует.

## Что нужно от владельца

| Что | Зачем |
| :--- | :--- |
| Сервер с Ubuntu 24.04, 2 vCPU, 4 ГБ RAM, 20 ГБ диска, публичный IPv4 | хватит на демо-вуз с запасом |
| Домен или поддомен для API, например `api.<домен>`, с A-записью на IP сервера | Caddy выпускает сертификат только для имени, которое указывает на сервер |
| Доступ по SSH-ключу (не паролем) | выкладка |
| Почта для Let's Encrypt | письма об истечении сертификата |
| Переменные проекта Vercel | `VITE_API_URL` веба |

Платный сервер записывается в [BUDGET.md](../BUDGET.md) до покупки.

## Первый запуск

На сервере:

```bash
# Docker и Compose
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker "$USER"   # перелогиниться

# Файрвол: только SSH и веб
sudo ufw allow OpenSSH && sudo ufw allow 80/tcp && sudo ufw allow 443 && sudo ufw enable

git clone https://github.com/Kennurken/nova.git && cd nova
cp infra/.env.prod.example infra/.env.prod
chmod 600 infra/.env.prod
```

Заполнить `infra/.env.prod`: каждый пароль — `openssl rand -hex 32`, ключ JWT — `openssl rand -base64 48`. Файл живёт только на сервере, в git и в чаты он не попадает.

```bash
docker compose -f infra/docker-compose.prod.yml --env-file infra/.env.prod up -d --build
docker compose -f infra/docker-compose.prod.yml --env-file infra/.env.prod logs migrate
curl -fsS https://<API_DOMAIN>/health/ready    # {"status":"ok"}
```

Docker сам публикует порты мимо `ufw`. Здесь это не дыра: в compose наружу смотрят только 80 и 443.

### Демо-вуз

Данные вымышленные, поэтому `ENVIRONMENT=demo` и явный флаг:

```bash
docker compose -f infra/docker-compose.prod.yml --env-file infra/.env.prod \
  run --rm api python -m app.cli seed-demo --i-know-this-is-not-prod
```

Команда один раз печатает общий пароль демо-аккаунтов и ссылки TOTP для ролей, которым он обязателен. Сохрани их в менеджер паролей, в Discord не пиши. Повторный запуск ничего не меняет; новый пароль — с `--reset-credentials`.

### Веб

В проекте Vercel, который смотрит в настоящий API: `VITE_API_URL=https://<API_DOMAIN>`, `VITE_DEMO` не задан. Демо-проект на `nova-demo-delta.vercel.app` остаётся с `VITE_DEMO=1`. Домен настоящего веба добавить в `CORS_ORIGINS` и перезапустить API:

```bash
docker compose -f infra/docker-compose.prod.yml --env-file infra/.env.prod up -d api
```

## Ограничения демо-сервера

- Форма заявки на пилот (`POST /public/pilot-requests`) на сервере открыта, но без подтверждения почты и капчи ([SECURITY_MODEL.md](../SECURITY_MODEL.md#публичная-заявка-на-пилот-demo-b5)). Для защиты хватает лимита по IP. Перед настоящим вузом сначала нужны LND-075 и LND-076.
- Данные только вымышленные (`ENVIRONMENT=demo`). Реальные данные вуза сюда не грузить: для них нужны сервер в РК и записи в [COMPLIANCE.md](../COMPLIANCE.md).

## Обновление

```bash
git pull --ff-only
docker compose -f infra/docker-compose.prod.yml --env-file infra/.env.prod up -d --build
```

`migrate` накатит новые миграции, затем пересоздастся API. Откат кода: `git checkout <прошлый коммит>` и тот же `up`. Миграции сами не откатываются: `alembic downgrade` запускается вручную и только после резервной копии.

## Резервные копии

Раз в сутки по cron (`crontab -e`):

```cron
15 3 * * * cd ~/nova && docker compose -f infra/docker-compose.prod.yml --env-file infra/.env.prod exec -T postgres pg_dump -U postgres -Fc nova > ~/backups/nova-$(date +\%F).dump && find ~/backups -name 'nova-*.dump' -mtime +7 -delete
```

Восстановление: `pg_restore -U postgres -d nova --clean` через `exec -T postgres`. Пока в базе только демо-данные, копия — это страховка от сломанной миграции, а не от потери данных вуза.

## Проверка после выкладки

- `https://<API_DOMAIN>/health/ready` отвечает `ok`.
- `curl -sI http://<API_DOMAIN>` даёт редирект на https.
- С другой машины `nc -z <IP> 5432` и `nc -z <IP> 6379` снаружи не проходят.
- Вход в веб под демо-студентом работает, оценки и рейтинг грузятся из API (вкладка Network: запросы идут на `<API_DOMAIN>`).
- `docker compose ... logs api` без трассировок.
