# Nova

Платформа для университета: мобильное приложение **Nova** для студентов и веб-кабинет для кураторов, деканата и ректората.

Проблемы, которые решаем:
1. Первокурсник не может найти свою группу, куратора и одногруппников.
2. Не знает, где аудитория, кабинет преподавателя, кафедра, этаж.
3. Не в курсе своих оценок: нужны мгновенные уведомления.
4. Куратор пишет каждому студенту отдельно вместо одной рассылки на группу.
5. Нет живой карты корпуса: какая аудитория свободна прямо сейчас.

Статус: **MVP.** В `main` слиты монорепо и общие пакеты (S0), Docker и CI (D0), каркас API с изоляцией вузов (B0), дизайн-система веба (U0). Вход (B1, PR #12) и структура вуза (B2) — на подходе.

## Запуск проверок

Нужны Node 22 и pnpm 11.

```bash
pnpm install
pnpm check
```

`pnpm check` гоняет формат, линтер, типы, тесты и сборку во всех пакетах.

| Пакет | Что внутри |
|:---|:---|
| `packages/types` | Роли, языки, идентификаторы вуза и пользователя |
| `packages/i18n` | Строки интерфейса на казахском, русском и английском |
| `packages/ui-tokens` | Цвета, шрифт, отступы варианта A «Указатель» |
| `packages/api-client` | Клиент API для веба и мобилки |

## Документы

| Документ | Что внутри |
|:---|:---|
| [AGENTS.md](AGENTS.md) | Правила для ИИ и людей. Читать первым. |
| [docs/AI_TEAM.md](docs/AI_TEAM.md) | Три агента Claude и резервный аккаунт, Discord TEAM, изоляция |
| [docs/team/](docs/team/PROTOCOL.md) | Протокол команды, характер агентов, каналы Discord, смена аккаунтов и хендофф |
| [docs/PRODUCT.md](docs/PRODUCT.md) | Роли, функции, сценарии |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Все треки (U, M, B, AS, ASM, D) и фазы |
| [docs/STACK.md](docs/STACK.md) | Стек и почему он такой |
| [docs/SECURITY_MODEL.md](docs/SECURITY_MODEL.md) | Модель угроз, роли, журнал аудита |
| [docs/COMPLIANCE.md](docs/COMPLIANCE.md) | Право и доверие: политики, согласия, честный интерфейс, лицензии |
| [docs/BUDGET.md](docs/BUDGET.md) | Бюджет и бесплатные тарифы |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Принятые решения основателя |
| [docs/OPEN_QUESTIONS.md](docs/OPEN_QUESTIONS.md) | Открытые вопросы |
| [docs/research/REFERENCES.md](docs/research/REFERENCES.md) | Ресёрч: Neptun, Platonus, Univer, позиционирование |
| [docs/design/README.md](docs/design/README.md) | Три варианта дизайна и рекомендация |
| [docs/CHANGELOG.md](docs/CHANGELOG.md) | Изменения |
| [infra/README.md](infra/README.md) | Локальный запуск в Docker и CI |
