# Стек

Ruling (2026-11-12): стек подтверждён.

Принцип: всё бесплатное и открытое, минимум языков, максимум общего кода. Скорость интерфейса решается архитектурой (кэш, живые обновления, оптимистичный UI), а не количеством языков.

| Слой | Выбор | Почему |
|:---|:---|:---|
| Веб | React 19 + Vite + TypeScript, TanStack Router/Query, Tailwind CSS | Быстрый SPA для кабинетов, нет нужды в SEO, мгновенная навигация |
| Мобилка | Expo (React Native) + TypeScript | Один язык с вебом, общие типы, клиент API, токены дизайна; OTA-обновления бесплатно |
| Общее | pnpm 11 + Turborepo, `packages/*`, Node 22 | Один репозиторий, одна сборка. Общие пакеты отдаются исходниками TypeScript, без отдельной сборки |
| Качество кода | TypeScript 6 (strict), ESLint + typescript-eslint, Prettier, Vitest | Одна команда `pnpm check`: формат, линтер, типы, тесты, сборка. TypeScript 7 не берём, пока его не поддержит typescript-eslint |
| API | Python 3.12 + FastAPI + SQLAlchemy 2 + Pydantic 2 | Быстро писать, асинхронно, автодокументация OpenAPI → генерация клиента для веба и мобилки |
| Качество кода API | `uv` (зависимости, `uv.lock`), Ruff (линтер и формат), mypy (strict), pytest + pytest-asyncio на настоящем Postgres 16 | Один быстрый инструмент на зависимости, один на линтер и формат; тесты изоляции вузов не верят SQLite и мокам |
| Вход и 2FA (API) | `argon2-cffi` (Argon2id), PyJWT (access-токены HS256), `redis` (redis-py, лимиты попыток), `pyotp` (TOTP) | Бесплатные, маленькие и стандартные библиотеки; Redis уже есть в стеке |
| Импорт структуры (API) | `openpyxl` (чтение XLSX, только в режиме чтения, формулы не вычисляются), `defusedxml` (защита разбора XML от «бомб»); CSV читает стандартная библиотека | Бесплатные (MIT и PSF). Файл приходит телом запроса, поэтому `python-multipart` не нужен |
| Фоновые задачи | ARQ (на Redis) | Рассылки на тысячи студентов не тормозят API |
| База | PostgreSQL 16 (`pg_trgm`, `unaccent`, Row-Level Security) | Нечёткий поиск по именам без отдельного поискового движка; RLS изолирует данные вузов |
| Кэш, очереди, живые события | Redis 7 (или Valkey) | Pub/sub для WebSocket: статус аудиторий, живая оценка модуля |
| Push | Firebase Cloud Messaging (Android), Web Push / VAPID (PWA, в том числе iOS 16.4+), APNs после Apple Developer | Бесплатно; iOS без 99 $ до пилота |
| PWA | `vite-plugin-pwa` в `apps/web/` | Студенческий вход для iOS без App Store (U8) |
| Переводы | `packages/i18n`, файлы `locales/{kk,ru,en}/` | Одни строки для веба и мобилки |
| Карта | Свой редактор на SVG, хранение планов в JSON | Как упрощённая Figma, без платных картографических сервисов |
| Контейнеры | Docker + Docker Compose | Одинаково локально и на сервере |
| TLS и прокси на сервере | Caddy 2 (`infra/Caddyfile`), сертификаты Let's Encrypt | Сам выпускает и продлевает сертификат, конфиг в 30 строк ([ops/deploy.md](ops/deploy.md)) |
| CI | GitHub Actions: gitleaks, Lighthouse CI, `uv` и `ruff` для API | Репозиторий публичный (с 2026-12-18, кончились платные минуты приватного) — Actions бесплатны без лимита. Действия закреплены по хешу коммита |

## Rust и Java — когда и зачем

- **Rust:** не на старте. Подключаем только если замер покажет узкое место (например шлюз WebSocket на 10 000+ одновременных соединений). Тогда отдельный сервис на Axum.
- **Java:** не нужна. Она добавляет третий язык и вторую экосистему без выигрыша. Исключение: если интеграция с системой вуза доступна только через Java-библиотеку.
- **Django:** не берём вместе с FastAPI: два веб-фреймворка на Python — двойная поддержка. Админку пишем в своём веб-кабинете.

## Почему не тормозит

1. Ответы API кэшируются в TanStack Query, экраны открываются из кэша мгновенно, обновляются в фоне.
2. Оптимистичные обновления: оценка появляется на экране до ответа сервера.
3. WebSocket вместо опроса для живых данных.
4. Списки студентов виртуализированы (тысячи строк без лагов).
5. Бюджет производительности в CI (шаг D0, Lighthouse CI): LCP < 2,5 с (решение 2026-11-29; цель 2 с на главных экранах остаётся для волны 4), TBT < 200 мс (лабораторная замена INP, сам INP < 200 мс проверяем на живых пользователях), размер бандла веба < 350 КБ gzip целиком и JS < 170 КБ на старте (решение 2026-12-17).

## Зависимости мобилки (`apps/mobile`, шаг M0)

| Пакет | Зачем |
|:---|:---|
| `expo` 58, `react-native` 0.88, `expo-router` | каркас и маршруты по файлам |
| `react-native-reanimated`, `react-native-worklets`, `react-native-gesture-handler` | анимации и жесты на потоке интерфейса; «уменьшить движение» системы соблюдается |
| `react-native-svg`, `expo-linear-gradient` | график, иконки, фон карточки следующей пары |
| `expo-secure-store` | refresh-токен, язык и тема |
| `expo-haptics`, `expo-localization`, `expo-splash-screen`, `expo-system-ui`, `expo-status-bar`, `expo-font`, `expo-constants`, `expo-linking`, `react-native-screens`, `react-native-safe-area-context` | отклик, язык телефона, заставка, системные панели, то, что нужно маршрутам |
| `@expo-google-fonts/golos-text` | Golos Text файлами в сборке (OFL-1.1), без обращения к Google Fonts |

Все модули есть в Expo Go. Адрес API задаёт `EXPO_PUBLIC_API_URL` при сборке. Без сервера: `pnpm --filter @nova/mobile demo-api` отдаёт демо-вуз веба на `localhost:8000`. На Windows APK собирает `apps/mobile/scripts/android-build.sh`: путь внутри `node_modules` pnpm слишком длинный для `ninja`.

## Зависимости веба (`apps/web`, шаг U0)

| Пакет | Зачем |
|:---|:---|
| `react`, `react-dom` 19 | интерфейс |
| `@tanstack/react-router` | маршруты, ленивая загрузка экранов |
| `@tanstack/react-query` | кэш ответов API (подключён, запросов пока нет) |
| `tailwindcss` 4 + `@tailwindcss/vite` | стили; тема Tailwind генерируется из `@nova/ui-tokens`, своих цветов и размеров в приложении нет |
| `vite` 8 + `@vitejs/plugin-react` | сборка и дев-сервер |
| `@testing-library/react`, `@testing-library/user-event`, `jsdom` | тесты компонентов в Vitest |
| `eslint-plugin-react-hooks` | правила хуков поверх общего ESLint |

Шрифт Golos Text (переменный, OFL) лежит файлами в `apps/web/public/fonts/` (кириллица, кириллица-ext для казахских букв, латиница), без npm-пакета и без Google Fonts. Установка на телефон (DF18) без плагина и без service worker: `public/manifest.webmanifest`, иконки и экраны запуска iPhone в `public/pwa/`. Их собирает `apps/web/scripts/pwa-assets.sh` через `rsvg-convert` (librsvg, только на машине разработчика, в сборку не входит). UI-кита и библиотеки иконок нет: несколько геометрических иконок нарисованы в `apps/web/src/ui/icons.tsx`. Бандл на старте: 111 КБ gzip JS + 6 КБ CSS при бюджете 170 КБ JS на старте.
