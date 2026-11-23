# Правила для ИИ (Claude Code, Cursor, Gemini, OpenRouter-агенты) и людей — репозиторий Zofu

Основатель и владелец: Ken. Только владелец сливает в `main` и выкладывает.

## Сначала

1. Прочитай [docs/ROADMAP.md](docs/ROADMAP.md) и найди свой шаг (например `U1`, `B2`, `AS1`). Работай **только** в рамках одного шага.
2. Если у шага есть план в `docs/plans/<ID>.md`, он главнее этого файла там, где они расходятся.
3. Не нашёл ответа в документах — спроси владельца, не додумывай.
4. Ты один из четырёх агентов команды: прочитай [docs/AI_TEAM.md](docs/AI_TEAM.md) — кто какой трек ведёт, как брать шаг и что нельзя выносить за пределы Zofu.

## Треки и владение файлами

| Трек | Что | Папка |
|:---|:---|:---|
| `U` | Веб-интерфейс (кабинеты, карта, редактор карты) | `apps/web/` |
| `M` | Мобильное приложение Zofu (интерфейс) | `apps/mobile/` |
| `B` | Бэкенд, API, база, очереди | `services/api/`, `services/worker/` |
| `AS` | Безопасность веба и API | `docs/security/web/`, `services/api/app/security/` |
| `ASM` | Безопасность мобильного приложения | `docs/security/mobile/`, `apps/mobile/src/security/` |
| `D` | Docker, CI, инфраструктура, выкладка | `infra/`, `.github/` |
| `S` | Общие пакеты (типы, клиент API, дизайн-токены, переводы) | `packages/` |

Два агента никогда не правят одни и те же пути одновременно. Изменение в `packages/` идёт отдельным шагом раньше потребителей.

## Живые документы — обновлять в том же коммите

| Документ | Обновить, когда |
|:---|:---|
| [docs/ROADMAP.md](docs/ROADMAP.md) | шаг начат, закончен, разбит или передвинут |
| [docs/PRODUCT.md](docs/PRODUCT.md) | поменялось то, что видит пользователь, или права роли |
| [docs/STACK.md](docs/STACK.md) | добавлена или убрана зависимость, сервис, язык |
| [docs/SECURITY_MODEL.md](docs/SECURITY_MODEL.md) | новая роль, право, точка входа, секрет, хранилище персональных данных |
| [docs/DECISIONS.md](docs/DECISIONS.md) | владелец принял решение (`Ruling:`) |
| [docs/CHANGELOG.md](docs/CHANGELOG.md) | любое заметное изменение |

## Git

- Ветка на каждый шаг от свежего `main`: `feat/U1-login`, `fix/B2-grades-race`, `refactor/...`, `chore/...`.
- Коммиты: `type(scope): описание`, например `feat(grades): push notification on new grade`.
- Перед пушем: `git fetch origin main && git rebase origin/main`, все проверки зелёные.
- Никаких force push в общие ветки. В `main` напрямую не пушить.

## Нельзя

- Коммитить `.env`, ключи, токены, дампы баз, реальные персональные данные студентов.
- Добавлять способ изменить оценку, роль или журнал **в обход журнала аудита**. Любое изменение оценки пишется в неизменяемый журнал (см. [docs/SECURITY_MODEL.md](docs/SECURITY_MODEL.md)). Это правило не отменяется ни одной ролью.
- Тянуть платный сервис без записи в [docs/BUDGET.md](docs/BUDGET.md) и «да» владельца.
- Новые строки интерфейса только на одном языке: каждая строка сразу на **казахском, русском и английском** (`packages/i18n/locales/{kk,ru,en}/`).
- Запрос к данным вуза без фильтра по `university_id`. Данные одного вуза никогда не видны другому.

## Готово, когда

- Тесты, линтер, типы и сборка чистые, без новых предупреждений.
- Интерфейс проверен в браузере на 360 и 1280 px (веб) или на эмуляторе (мобилка).
- Живые документы обновлены.

## Дизайн (обязательно для шагов `U` и `M`)

Перед вёрсткой: `ui-ux-pro-max`, `frontend-design`, `taste-skill`, `design-first-ui-prompting`. Во время: `no-ai-design-slop`, `make-interfaces-feel-better`, `emil-design-eng`, `react-best-practices`; для анимаций `animate`, `motion-design`, `choreograph`, `apple-design`. Перед сдачей: `audit-ai-design-slop`, `web-design-guidelines`, `accessibility`, `break-ui`, `review-animations`, `animation-performance`, `core-web-vitals`. В отчёте указать, какие использованы.
