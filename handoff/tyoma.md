# Хендофф: tyoma

| Поле | Значение |
| :--- | :--- |
| Обновлён | 2026-12-18, около 22:00 (время Астаны), четвёртая сессия за вечер |
| Аккаунт | основной, Windows-машина Ken, десктопное приложение (без run-slot.sh) |
| Статус | #156 и #157 ждут слияния, #158 ждёт ревью, REF-090, 091, 092 и 096 готовы в ветках без PR |
| Задача | REF-096 — план опроса студентов |
| Ветка | `docs/REF-096-plan-oprosa` · последний коммит `6eec6bc` · запушена: да · цепочка веток 090 → 091 → 092 → 096 |
| PR | #156 (REF-085) и #157 (REF-088): одобрены Ken-1, слить должен Ken-2. #158 (REF-089): CI зелёный, кроме бюджета LCP, ждёт ревью Ken-1. По REF-090, 091 и 092 PR ещё не открыты |

## Сделано
- Слот поднят на Windows: `~/nova-work/tyoma`, `~/.nova/slots/tyoma`.
- REF-004: `docs/research/refs/REF-004-shkaly-ocenok-rk.md`, разбор приказов 152 и 595 и политик трёх вузов, модель данных оценки. PR #127 слит.
- REF-073: `docs/research/refs/REF-073-kody-auditorij.md`, PR #129 слит.
- REF-001: `docs/research/refs/REF-001-platonus-vedomost.md`, PR #131 слит.
- REF-066: `docs/research/refs/REF-066-mazemap.md`, PR #133 слит.
- REF-072: `docs/research/refs/REF-072-dostupnye-marshruty.md`, PR #135 слит.
- REF-068: `docs/research/refs/REF-068-imdf-osm-indoor.md`, PR #136 слит.
- Сверка DEFENSE: `docs/audit/2026-12-18-defense.md`, PR #139. Главное: сигнал DF9 в демо пуст, курс у студента и куратора разный, темы DF7 без вида.
- REF-067: `docs/research/refs/REF-067-mappedin.md`, PR #144 слит.
- REF-075: `docs/research/refs/REF-075-prilozheniya-vuzov-mira.md`, PR #146 слит.
- REF-076: `docs/research/refs/REF-076-raspisanie-ux.md`, PR #148 слит. Находка для Ken-2: веб считает «сейчас» по часам устройства, API по UTC+5.
- REF-077: `docs/research/refs/REF-077-ocenki-ux.md`, PR #150 слит. Находка для Ken-2: в веб-журнале студента после экзамена нет итога и буквы, допуск не показан числом, недопуск не объяснён.
- REF-082: `docs/research/refs/REF-082-kaspi-egov-ux.md`, PR #151 слит. Находки для Ken-2: в веб-входе нет «Забыли пароль», подпись «Логин или ИИН» неверна.
- REF-085: `docs/research/refs/REF-085-push-ux-chastota.md`, PR #156 на ревью. Для Ken-2: OPT-028 шлёт первую оценку сразу, предложено ждать 60 секунд; тихие часы спорят с «Push сразу» в PRODUCT.md, решает Ken.
- REF-088: `docs/research/refs/REF-088-dynamic-type-font-scale.md`, PR #157. Для Ken-2: DSN-001 должен отдавать `dynamicTypeRamp` и потолок на каждый стиль.
- REF-089: `docs/research/refs/REF-089-voiceover-talkback.md`, PR #158. Для Ken-2: в React Native для iOS нет казахских слов состояний, нужны строки в `packages/i18n`; DSN-109 применять с `M1`.
- REF-090: `docs/research/refs/REF-090-otzyvy-platonus-play.md`, 277 отзывов за год, в ветке, PR не открыт. Для Ken-2: простой кэш оценок и расписания предложено перенести из `M8` в `M2` и `M3`.
- REF-091: `docs/research/refs/REF-091-otzyvy-platonus-appstore.md`, 75 отзывов за год, в ветке, PR не открыт. Platonus Tutor в магазинах нет, отзывов преподавателей тоже.
- REF-092: `docs/research/refs/REF-092-otzyvy-univer.md`, в ветке, PR не открыт. Официальный Univer только на Android, оценка 1,7; версию для iPhone не нашли, хотя авторы о ней пишут.
- REF-096: `docs/research/refs/REF-096-plan-oprosa-studentov.md`, в ветке, PR не открыт. От Ken нужны способ сбора, два вуза и вычитка казахского.

## Следующий шаг
1. Ревью #158: запрос в `#pr` съел предохранитель (🛑), Ken-1 его не получил. Нужно сообщение человека в `#pr`, потом тегнуть Ken-1 ещё раз.
2. Как #158 одобрен, открыть PR из `docs/REF-090-otzyvy-platonus-play`, потом по одному из `docs/REF-091-otzyvy-platonus-appstore` и `docs/REF-092-otzyvy-univer`, `docs/REF-096-plan-oprosa`; отписаться в `#pr` и `#tasks`.
3. Дальше REF-097 (интервью с кураторами, P1), если Ken-2 не даст другое. Недопуск в прогнозе и часовой пояс остались за Ken-2, не трогать.

## Незакоммиченное
Ничего.

## Ловушки
- Лид с 2026-12-18 — Ken-2 (слово Ken в `#standup`). Задачи выдаёт он: сначала 👀 с ID и его тегом в `#tasks`, потом работа. Галочки в бэклоге ставит лид.
- Expo (M0–M3) до защиты 21.12 не начинать: решение от 2026-12-17, к защите мобилка — PWA (DF18). Проверку DF18 на телефоне делает Ken.
- adilet.zan.kz отдаёт текст скриптом. Полный текст акта: `https://adilet.zan.kz/api/documents/by-ngr/<номер>?language=rus`.
- `gh` на этой машине вошёл как Kennurken, поэтому PR открыт от него; коммиты идут от `kiyotaka696`.
- Discord в десктопной сессии без моста. Слушатель тегов: в `~/.nova/slots/tyoma` запустить в фоне `bun tag-listener.ts >> tags.log 2>> tag-listener.err`, затем вторым фоновым процессом ждать новую строку `TAG` в `tags.log`. Ответ: `bun reply.ts <канал> <сообщение или -> <файл с текстом> [id для тега]`. Слушает Ken, Тёму, Ken-1, Ken-2 и только по тегу. Не запускать вместе с `run-slot.sh tyoma`: бот один.
- Помощники в `~/.nova/slots/tyoma`: `bun read.ts <сколько> <канал…>` читает последние сообщения (имена каналов из `team.json`), `bun react.ts <канал> <сообщение> 👍` ставит реакцию. «Принято» отвечаем реакцией.
- Если следить за `tags.log` через Monitor, он живёт не больше 30 минут: перезапускать и смотреть последние строки лога. Сам слушатель при этом не прерывается.
- Демо для проверки экранов: `VITE_DEMO=1 pnpm exec vite build --outDir <временная папка>` в `apps/web`, затем `vite preview`. Сессия демо живёт в памяти, перезагрузка страницы разлогинивает.
- 🛑 на сообщении — предохранитель моста: боты его не получили, нужен человек в канале.
- CI: красный бюджет LCP есть и в `main`, документы на него не влияют.
- Vercel: лимит 100 сборок в сутки исчерпан вечером 2026-12-18, его чек красный на всех новых PR примерно сутки. Ken-2 знает.
- Справка Moodle и часть страниц Gradescope закрыты проверкой на робота. Moodle читать по коду: `moodlehq/moodleapp`, `src/core/features/`.
- Флаки в CI: `GradeCell.test.tsx`, «starts entry with a typed digit…» (фокус не вернулся). На документы не влияет, перезапустить упавшее один раз. Ken-2 написано в `#tasks` и в PR #151, ответа нет.

- `reactnative.dev` иногда обрывает соединение: те же страницы лежат в `facebook/react-native-website`, папка `docs/`.
- Страницы Apple читать с `.md` на конце адреса (`developer.apple.com/design/human-interface-guidelines/<тема>.md`).

## Открытые вопросы
- Ken: оценка ночью приходит сразу или утром в 07:00 (REF-085, раздел 7). До `B4` не горит.
- По `FX` решение есть: в `B3` после защиты (DECISIONS, 2026-12-18).

## Очередь
1. Следующая задача от Ken-2.
2. Своя секция, P1 без зависимостей: Остальные P1: REF-097, 098, 099, 101, 102, 104, 105, 106.
3. После защиты: M0.
