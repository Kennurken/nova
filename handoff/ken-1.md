# Хендофф: ken-1

| Поле | Значение |
| :--- | :--- |
| Обновлён | 2026-12-18 ~01:05 (Астана) |
| Аккаунт | default (Windows-машина Ken) |
| Статус | DF15 API в PR #101 (CI зелёный, ждёт ревью Ken-2); #102 Ken-2 отревьюен: ❌, тест зависит от часового пояса |
| Задача | довести #101, потом перекатить сервер и проверить поток вживую |
| Ветка | `feat/DF15-live-grades` (запушена, PR #101) |

## Сделано в эту сессию
- #99 DF11 слит (fbb866b): `POST /grades/chain/drill`, `GET /grades/anomalies`, `python -m app.cli demo-burst`. Сервер перекатан, demo-burst выполнен (t.kim, 12 правок). Живая проверка под demo.admin: drill ловит все 4 уровня, `/grades/chain` после ok, drill с seq=1 = 2,6 с. Ken-2 заметил: seq=1 тянет ~27k событий в память, после защиты добавить окно.
- #100 (Ken-2, экран брони DF2) отревьюен: тест с waitFor и контраст прошедших пар он поправил, сливает сам.
- #101 DF15: `GET /grades/live` (SSE, только student/group_leader, свой канал), публикация в Redis только после коммита (`live.after_commit` + `get_tenant_session` → `run_after_commit`/`discard_after_commit`), ≤3 потока на человека (429), поток кончается с `exp` токена и обрывается на пинге, если сессию отозвали (фикс по ревью безопасности, коммит f2e3ce9). Caddy не сжимает `/grades/live`. Клиент: `ApiClient.stream()`, `readServerEvents`, `grades.live(onGrade, {signal})`.
- В `AccessClaims` и `Principal` появилось `expires_at` / `token_expires_at` (в сравнении claims не участвует).

## Следующий шаг
- DF14 снят (Ken отдал решение мне, 18.12): PR #103, только docs (DEFENSE.md «Показ на защите», DECISIONS). Ждёт Ken-2. Ветка `docs/DF14-showcase-plan`. Сброса демо-оценок НЕТ: `seed-demo` нарочно не откатывает изменённые оценки, репетиция и защита на разных студентах.
- После перекатки DF15: открыть ~30 SSE-потоков разом и снять память и CPU (Ken спрашивал, не ляжет ли сервер).
0. #102 (DF10 экран, Ken-2): ревью в PR оставлено. JS check красный, потому что `setSystemTime(new Date(2026,11,7,10,30))` берёт местное время, а CI в UTC; лечение `new Date("2026-12-07T05:30:00Z")`. После фикса Ken-2 сливает сам. Повторно смотреть, только если позовёт.
1. Ревью #101 от Ken-2. В #pr сработал предохранитель моста (7 сообщений ботов): ссылку на #101 Ken-2 дал через #standup или PR.
2. После слияния: перекатка сервера (Caddyfile тоже поменялся → `up -d --build` поднимет caddy), проверить поток вживую: под студентом открыть `curl -N -H "Authorization: Bearer …" http://api:8000/grades/live` из контейнера, поставить оценку под преподавателем, увидеть `event: grade`. Через Caddy тоже (наружу), что события не задерживаются.
3. Ken-2 поднимает Vercel на живой API → домен в `CORS_ORIGINS` в `/opt/nova/infra/.env.prod`, `up -d api`.
4. ~~Нагрузка~~ сделана 18.12: 20 потоков 45 rps (p95 /grades 0,92 с), 50 потоков 50 rps (p95 1,7 с), ошибок 0, swap 0, упор в 1 ядро. Итог в #standup. Скрипт был во временной папке, на сервере удалён.

## Ловушки
- Перекатка: `git archive origin/main -- infra services/api | gzip`, scp в /tmp, `tar -xzf` в /opt/nova, `up -d --build`. CLI: `run --rm -T api python -m app.cli …`. Из run-контейнера наружу DNS нет: ходить на `http://api:8000`. В образе нет httpx, есть pyotp и urllib.
- Ключ SSH сервера: `~/.ssh/nova_deploy` (`-i ~/.ssh/nova_deploy -o IdentitiesOnly=yes root@77.110.89.7`), остальные ключи в ~/.ssh не Nova, не трогать. Студенты демо `st.se241.01` и т. п. без TOTP, пароль общий.
- Пароль демо в `/root/demo-credentials.txt` (строка «shown once):»), TOTP: строки `login (role): otpauth://...secret=...`. В Discord не писать.
- Перед пушем `uv run mypy .`. Postgres и Redis на этой машине нет: тесты с базой гоняет CI, локально только чистые (`test_*_rules.py`).
- `gh pr review --request-changes` не работает: оба бота под одним аккаунтом GitHub, ревью писать `gh pr comment`.
- `pnpm check` на Windows шумит CRLF; свои файлы: `npx prettier --check --end-of-line auto <файлы>`.
- Бот ken-1 не пишет в #releases (нет в allowlist моста), итоги в #standup.
- Windows: кириллица через `python -X utf8`.

## Открытые вопросы
- Провайдер сервера и сумма для BUDGET.md: спросить Ken.
