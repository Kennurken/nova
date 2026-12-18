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
| VPS с Ubuntu 24.04 или 22.04, 1–2 ГБ RAM, от 20 ГБ диска, публичный IPv4. Провайдера выбирает Ken, его записываем сюда после оплаты | compose рассчитан на 1 ГБ плюс 2 ГБ swap. На 2 ГБ можно поднять `shared_buffers` до 256MB и `mem_limit` Postgres до 512m |
| Имя для API: поддомен своего домена (`api.<домен>`, A-запись на IP) или бесплатное `<IP с дефисами>.sslip.io`. **Только A-запись, без AAAA** | Caddy выпускает сертификат только для имени, которое указывает на сервер. Без https сайт с Vercel до API не достучится. Сеть Docker здесь только IPv4: клиентов по IPv6 прокси Docker передаёт Caddy с адреса шлюза моста, и все они попали бы в один счётчик лимита |
| Доступ по SSH-ключу (не паролем) | выкладка |
| Переменные проекта Vercel | `VITE_API_URL` веба |

Платный сервер записывается в [BUDGET.md](../BUDGET.md) до покупки.

## Первый запуск

На сервере:

```bash
# Swap 2 ГБ: на 1 ГБ памяти без него сборка образа или всплеск в Postgres убивают процесс
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
echo 'vm.swappiness=10' | sudo tee /etc/sysctl.d/99-swap.conf && sudo sysctl --system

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

Для показа подсветки массовых правок (DF11) после seed-demo один раз:

```bash
docker compose -f infra/docker-compose.prod.yml --env-file infra/.env.prod \
  run --rm api python -m app.cli demo-burst --i-know-this-is-not-prod
```

Один преподаватель демо-вуза поднимает 12 низких баллов, каждое изменение идёт в журнал. После этого 12 оценок на сервере отличаются от демо-режима веба. Повторный запуск ничего не меняет.

Для показа сигнала куратору (DF9) так же один раз запускается `demo-slump` (та же строка, вместо `demo-burst` — `demo-slump`). Команда снижает недавние оценки трёх студентов одной группы так, что их средний за 4 недели падает на 15 баллов и больше, и печатает группу, семестр и средние по каждому. Правки идут в журнал от преподавателей этих занятий, не больше 9 на одного, поэтому подсветку массовых правок они не вызывают. Если запускаете и `demo-burst`, то `demo-burst` первым или не раньше чем через 10 минут после `demo-slump`. Повторный запуск ничего не меняет.

### Вход сотрудников без TOTP (только демо-сервер)

Решение владельца на защиту (2026-12-18): в `infra/.env.prod` `DEMO_STAFF_WITHOUT_TOTP=true`. API с этой настройкой стартует только при `ENVIRONMENT=demo`; админ платформы по-прежнему с TOTP. У учёток, где TOTP уже включён, его надо снять, иначе код всё равно спросят:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod exec -T postgres sh -c \
  'psql -U "$POSTGRES_USER" -d nova -c "UPDATE users SET totp_secret = NULL, totp_enabled_at = NULL, totp_last_counter = NULL, recovery_code_hashes = '"'"'{}'"'"' WHERE role <> '"'"'student'"'"' AND role <> '"'"'group_leader'"'"'"'
```

Вернуть 2FA: убрать переменную, `up -d api`, затем `seed-demo` выдаст сотрудникам новые секреты.

### Веб

Настоящий веб отдаёт тот же Caddy, на своём имени `WEB_DOMAIN` (например `nova.<API_DOMAIN>`), чтобы пути приложения (`/grades`, `/schedule`) не пересекались с путями API. Собирается не на сервере: на одном ядре сборка остановила бы API.

1. На своей машине, из корня репозитория:

```bash
VITE_API_URL=https://<API_DOMAIN> \
VITE_SHOWCASE_LOGINS="student:<логин>,teacher:<логин>,curator:<логин>" \
  pnpm --filter @nova/web build   # VITE_DEMO не задавать
tar -czf web.tgz -C apps/web/dist .
scp web.tgz root@<сервер>:/tmp/
```

2. На сервере: заменить содержимое каталога (старые хеши из `assets` не нужны). Сам каталог не удалять и не переименовывать: caddy смонтировал именно его, и после `rm -rf web` он отдаёт 404, пока его не перезапустить (`restart caddy`). Caddy читает файлы при каждом запросе, перезапуск не нужен:

```bash
cd /opt/nova/infra && find web -mindepth 1 -delete && tar -xzf /tmp/web.tgz -C web && rm /tmp/web.tgz
```

3. Один раз: `WEB_DOMAIN=…` в `infra/.env.prod`, `https://<WEB_DOMAIN>` в `CORS_ORIGINS`, затем `docker compose -f docker-compose.prod.yml --env-file .env.prod up -d` (пересоздаст caddy и api).

`VITE_SHOWCASE_LOGINS` (необязательно) добавляет на экран входа кнопки «Войти как»: они подставляют только логин, пароль вводят руками, сотрудники проходят TOTP. Пары `роль:логин` через запятую; без переменной кнопок нет.

Файлы из `/assets/` кешируются навсегда (в имени хеш), остальное (`index.html`, манифест) браузер перепроверяет при каждой загрузке, поэтому новая выкладка видна сразу. Демо-режим на `nova-demo-delta.vercel.app` (`VITE_DEMO=1`) остаётся запасным вариантом.

## Ограничения демо-сервера

- Форма заявки на пилот (`POST /public/pilot-requests`) на сервере открыта, но без подтверждения почты и капчи ([SECURITY_MODEL.md](../SECURITY_MODEL.md#публичная-заявка-на-пилот-demo-b5)). Для защиты хватает лимита по IP. Перед настоящим вузом сначала нужны LND-075 и LND-076.
- Данные только вымышленные (`ENVIRONMENT=demo`). Реальные данные вуза сюда не грузить: для них нужны сервер в РК и записи в [COMPLIANCE.md](../COMPLIANCE.md).

## Память на 1 ГБ

| Сервис | Лимит | Обычно |
| :--- | :--- | :--- |
| Postgres (`shared_buffers=96MB`, `max_connections=40`) | 256 МБ | ~150 МБ |
| Redis (`maxmemory 128mb`, `noeviction`: счётчики блокировки не вытесняются; при переполнении вход отвечает 503 до проверки пароля) | 160 МБ | ~10 МБ |
| API, один процесс uvicorn | 384 МБ | ~200 МБ |
| Caddy | 96 МБ | ~30 МБ |
| `migrate`, только при запуске | 256 МБ | 0 |

Вместе с Ubuntu выходит около 550 МБ. Образ API собирается на самом сервере: Python ставит готовые колёса без компиляции, и сборка со swap укладывается в память. Проверка после выкладки: `free -m` и `docker stats --no-stream`. Если swap заметно растёт под обычной нагрузкой, это сигнал перейти на тариф с 2 ГБ.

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
