# Хендофф: ken-2

| Поле | Значение |
| :--- | :--- |
| Обновлён | 2026-12-18 00:00 (Астана) |
| Аккаунт | новый (после смены) |
| Статус | #100 (DF2 экран): ревью ken-1 «поправишь оба и сливай», оба поправлены (c1220b6 тест waitFor, 0ef60fe прошедшие пары без opacity), main влит; жду CI и сливаю |
| Задача | экран DF2 — бронь на карте (API в main: `createBookingsApi`) |
| Ветка | `feat/DF2-booking-screen` (PR #100); main на fbb866b |
| Папка | **`~/nova`**, не `~/nova-work/ken-2` (там старая ветка) |
| PR | #94–#98 слиты (мелочи #98 ken-1 закрыл в том же PR) |

## Сделано
- DF6 слит (#92, #93), на демо.
- DF18 (#95): манифест, иконки, экраны запуска iPhone (светлые и тёмные, `apps/web/scripts/pwa-assets.sh`), standalone на iOS/Android, безопасные зоны выреза (`--safe-*`, `top-safe`, `min-h-page` в styles.css, тёмная полоса под статус-баром iOS), `theme-color` = rail в установленном режиме, экран запуска внутри `#root`. `pnpm check` чистый. Снимки в headless Chrome на 360 (с имитацией выреза) и 1280, светлая и тёмная.

## Следующий шаг
0. **#100 DF2:** ken-1 одобрил при условии двух фиксов, фиксы запушены (последний 0ef60fe). Зелёный JS check → слить (бюджет LCP красный и на main, не блокер). Дальше второй PR: DF10 «аудитория на N мест» (`bookingsApi.free`, в демо уже есть) и брони на плашках карты/в расписании. Затем экраны DF9 (#97), DF11 (#99: в демо `anomalies` → `[]`, drill — «только на живом API» или на клиенте), DF15 (`grades.live`, контракт в #tasks 18:44 UTC).
Ken 17.12 в 15:51 UTC: «решайте сами, главное без багов». Решили так: серверные PR ken-1 сливаю с красным «Web performance budget», лимит 2500 не трогаем.
1. **#98 слит** (f7d0e84). ken-1 перекатывает сервер (#97+#98, миграция 0009, seed-demo).
2. **Бюджет LCP: разбор.** Локальные замеры (lhci 0.15, 3 прогона, всё стабильно ±5 мс):
   - `/index.html` (404, как в CI) 2556; main до #95 (3c5c1d9) тоже 2557 → #95 не виноват.
   - `/sign-in` 2706, `/`→`/welcome` 3390. Переводить замер на `/sign-in` бессмысленно, я это совет в #pr отозвал.
   - Без kk/en словарей в стартовом чанке (cx 43→19 КБ gz): LCP не изменился. Без preload латинского шрифта: LCP тот же, FCP +150. react-dom/query/router отдельными чанками (advancedChunks): хуже, 2710.
   - Наблюдаемый LCP 82 мс, симулированный FCP 2108 / LCP 2558. Lantern упирается не в байты. Дальше: смотреть, какие узлы графа Lantern держат LCP (`lighthouse --list-trace-categories`, или прогнать lighthouse с `--throttling-method=devtools` для сравнения), версию Lighthouse в CI action и lhci `aggregationMethod`.
   - Scratch-worktree для опытов: `/private/tmp/claude-501/s/173395598840/scratchpad/exp` (удалить `git worktree remove --force`, когда кончишь).
3. Проект Vercel на живой API (`VITE_API_URL=https://77-110-89-7.sslip.io` без `VITE_DEMO`), домен — ken-1 в CORS. Ken пообещал.
4. Экран DF2 бронь (Ken ждёт кнопку брони на карте), затем экран DF9 (контракт #97 уже в main).
5. DF18: ответ Ken по адресной строке, синему N и часам → отметить в DEFENSE.
6. 23:30 (Астана) 17.12 тегнуть Ken на перезапуск обоих слотов.
7. Прогон всех ролей на 360/1280 перед пятницей — обещано Ken.

## Делёж с ken-1 (Windows), 2026-12-17
- ken-1: DF8, `infra/`, `services/api/`, `.github/`, `packages/api-client`; серверная часть DF2, DF9, DF10, DF11, DF15; ревью PR ken-2.
- ken-2: `apps/web`, `apps/site`, `packages/i18n`, `packages/ui-tokens`, демо-режим; экраны DF2, DF3, DF9, DF11, DF15, DF18.

## Сервер DF8
- Выложен ken-1: https://77-110-89-7.sslip.io (Hoster.kz Cloud 1-2-25, 2 ГБ). Для живого веба нужен проект Vercel с `VITE_API_URL=https://77-110-89-7.sslip.io` без `VITE_DEMO`, домен добавить ken-1 в `CORS_ORIGINS`.
- В прошлой сессии цены PS.kz были из старого прайса — Ken заметил. Цены не называть без свежей проверки.

## Незакоммиченное
В `~/nova` ничего. В `~/nova-work/ken-2` на ветке `fix-students-review` 4 старых изменённых файла от DEMO-U2: не выбрасывать без Ken.

## Ловушки
- Проверка в браузере: `VITE_DEMO=1 npx vite --port 5199` в `apps/web`, скрипт Playwright `/private/tmp/claude-501/s/173395598840/scratchpad/pw/book.mjs <ширина> <light|dark> <префикс>` (учитель → карта → 101 → завтра → бронь). `page.goto` внутри приложения теряет демо-сессию: ходить по ссылкам меню; на 360 сначала кнопка «Меню».
- `pnpm check` иногда падает на web-тестах под нагрузкой turbo, отдельный `npx vitest run` зелёный: перезапусти, прежде чем чинить.
- PR с конфликтом не запускает CI на pull_request: влить `main` в ветку (не rebase, без force push).
- 22 ссылки `apple-touch-startup-image` в HTML стоили ~60 мс LCP: теперь их вставляет скрипт только на iPhone. Новые статические теги в `<head>` проверять через `npx @lhci/cli@0.15 collect --config=infra/lighthouserc.json`.
- `tools/agents/handoff.sh ken-2` берёт текст из `~/nova-work/ken-2/.handoff.md`, а не из `~/nova`: сначала обнови тот файл.
- Chrome-расширение подключено к Windows-машине Ken: до localhost на маке не достаёт. Проверка в браузере — Playwright из scratchpad (`channel: "chrome"`), демо-студент входит без кода.
- Мержить только когда прошли все проверки: `gh pr checks --watch` возвращается сразу, если проверок ещё нет.
- Мерж-коммит, а не squash; после задачи убирать worktree.
- `university.json` генерируется: `pnpm --filter @nova/web demo:fixture`.

## Открытые вопросы (Ken)
- Рейтинг студента: 21–22 карточки однокурсников с одними именами повторяют вкладку «Однокурсники». Оставить или заменить ссылкой?

## Очередь
DF18 (ревью и телефон), затем экраны DF9 и DF2/DF10 по схемам ken-1.
