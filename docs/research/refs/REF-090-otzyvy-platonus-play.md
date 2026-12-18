# REF-090: отзывы о приложении Platonus в Google Play

Дата: 2026-12-18. Для чего: основа мобилки `M0`, экран оценок `M3`.

**Коротко.** Разобрали все 277 отзывов с текстом за год. Почти половина, 131, о том, что нельзя войти или приложение не работает. Второе по силе чувство это раздражение от лишнего: жалоба на чаты и музыку собрала 124 отметки «полезно», больше любой другой. Студенту нужны оценки, расписание и отметка на паре, сразу и без нового входа.

## 1. Что смотрели

| Что | Значение |
| :--- | :--- |
| Приложение | [Platonus App](https://play.google.com/store/apps/details?id=com.platonusstudent&hl=ru&gl=KZ), код `com.platonusstudent`, разработчик Platonus LLP |
| На странице 2026-12-18 | оценка 3,9, около 4,9 тыс. оценок, больше 100 тыс. скачиваний, обновлено 3 ноября 2025 |
| Отзывы | 277 за период с 18 декабря 2025 по 16 декабря 2026, на русском, казахском и английском |
| Как собрали | публичная лента отзывов, сначала новые, до границы в один год |
| Как считали | прочитали каждый и разнесли по группам вручную; один отзыв может попасть в несколько групп; размечал один человек, границы групп спорные, точность ± несколько отзывов |

Имён, аватаров и номеров студентов здесь нет. Ссылки ведут на публичные отзывы в магазине.

| Оценка | 1 | 2 | 3 | 4 | 5 |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **Отзывов** | 198 | 13 | 13 | 6 | 47 |

Средняя по этим отзывам 1,9, а на странице 3,9. Это не противоречие: на странице учтены все оценки, в том числе без текста и старые, а пишут чаще недовольные. Поэтому доли ниже показывают, на что жалуются, а не сколько студентов недовольно.

В 90 отзывах причины нет: «ужас», «керемет», один смайлик. Разработчик ответил на один отзыв из 277.

## 2. Боль → частота → что делаем в Nova

| Боль | Отзывов | Доля | «Полезно» | Что делаем в Nova | Примеры |
| :--- | ---: | ---: | ---: | :--- | :--- |
| **Не открывается, висит, тормозит** | 86 | 31 % | 98 | последние оценки и расписание открываются из памяти телефона, с пометкой времени | [1](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=b5d64b58-1500-4a4d-acf2-b715293cfb44) [2](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=900f9ed4-7739-453d-a811-f591956a906e) [3](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=24bedd2b-a4fb-487d-a8c6-dd875e980b9d) |
| **Выкидывает из аккаунта, не войти** | 58 | 21 % | 143 | долгая сессия уже есть в API (30 дней простоя, не дольше 90 дней); приложение хранит её в SecureStore и обновляет само | [4](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=b00a2546-689e-4830-9eef-488826ed0f64) [5](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=d7d738aa-0b09-4927-8c9c-b41b3fb5e44d) [6](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=fd3b4a9e-2086-4eee-b909-9037b57039b9) |
| **Неудобно и непонятно** | 25 | 9 % | 113 | четыре-пять разделов, главное на первом экране | [4](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=b00a2546-689e-4830-9eef-488826ed0f64) [7](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=f97a142d-2eba-4929-b2a3-b54aca0175ba) [8](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=e5b997e1-a30f-42d4-a2ab-819025ad47f8) |
| **QR на паре не срабатывает** | 20 | 7 % | 88 | QR в планах нет; правила на будущее в разделе 4 | [5](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=d7d738aa-0b09-4927-8c9c-b41b3fb5e44d) [9](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=35e96ccb-8806-4d39-891e-bdb1ccee3729) [10](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=59f1ef89-f641-4263-9466-b939e49db257) |
| **Лишнее: чаты, музыка, реклама** | 19 | 7 % | 243 | только учёба, рекламы нет | [11](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=571ff732-39f0-40b7-888f-2706f7eff9c1) [4](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=b00a2546-689e-4830-9eef-488826ed0f64) [12](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=b648ee5f-2541-45e0-9385-452a4c543de9) |
| **Не видно оценок или непонятен расчёт** | 18 | 6 % | 24 | оценки в одно касание, расчёт объяснён словами | [2](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=900f9ed4-7739-453d-a811-f591956a906e) [13](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=087cca46-e664-4b3c-a126-0c85fcf27435) [14](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=fd8dc909-79c4-448a-8bfd-64cf92fcea86) |
| **Нет функций сайта, не открыть справку** | 13 | 5 % | 28 | чего нет в приложении, честно открываем на сайте | [8](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=e5b997e1-a30f-42d4-a2ab-819025ad47f8) [15](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=4b352368-b63f-477f-af1c-b02879ce5a07) [16](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=3579cdf9-330a-4be5-a448-5d68152045ac) |
| **Страх за данные, слова о взломе** | 9 | 3 % | 20 | просим только нужные данные и пишем зачем | [12](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=b648ee5f-2541-45e0-9385-452a4c543de9) [17](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=321a6324-260d-469c-b553-741fb662da0b) [18](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=accd8571-3add-43e6-b9ac-f38006eec94d) |
| **«Назад» закрывает приложение** | 8 | 3 % | 12 | «Назад» ведёт на прошлый экран | [19](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=946f16b4-7108-4b92-889b-26eb198f943d) [20](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=78731e87-4938-442d-bf18-80c7e965fc26) [21](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=b68e4101-7d02-4551-989e-a38006ae9d0c) |
| **Уведомления: нет или завал** | 4 | 1 % | 6 | категории и лимиты из REF-085 | [22](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=c2e65a9e-7d1b-4511-b257-959bfa9f4ffe) [23](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=b7dfe6b8-8ee5-4acd-894c-414aaad6e13b) [24](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=3c9c0fcc-75b7-4bc4-ba24-3bd0232632d0) |

Сумма больше 277, потому что группы пересекаются.

## 3. О чём пишут

**Вход.** Самое частое: логин и пароль приходится вводить при каждом открытии, а автозаполнение не срабатывает ([5](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=d7d738aa-0b09-4927-8c9c-b41b3fb5e44d), [25](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=a5a5148d-df60-49a8-91e5-af282ced0e64)). Отдельно жалуются на SMS-код, который не приходит или сбрасывается, когда человек сворачивает приложение. Один автор просит PIN-код или биометрию, его отзыв отметили полезным 25 раз.

**Сессия.** Жалобы скачут вместе с учебным годом: 47 отзывов в марте, 42 в сентябре, 2 в июле. В первые 16 дней декабря 31 отзыв, многие о том, что несколько дней не посмотреть оценки ([26](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=fb9d99ba-fadb-4045-b129-57cd6a84baaa), [27](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=4bcf9d66-befe-49a9-bf56-0c4053fbb8ee)). Авторы некоторых связывают это со взломом. Это слова авторов, мы их не проверяли.

**QR на паре.** Код отсканирован, а пропуск всё равно стоит ([10](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=59f1ef89-f641-4263-9466-b939e49db257), [28](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=bb6a9e1f-350e-4f50-a60b-06249683f09f)). Для студента это не мелкая ошибка, а испорченная посещаемость. Ещё просят приближение камеры для больших аудиторий ([29](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=a162643b-6fbe-4ccb-a003-673d453a4821)) и говорят, что пяти минут на сканирование мало ([24](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=3c9c0fcc-75b7-4bc4-ba24-3bd0232632d0)).

**Суперапп.** Три из четырёх самых «полезных» отзывов о том, что чаты, музыка и Aitu закрыли собой учёбу ([11](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=571ff732-39f0-40b7-888f-2706f7eff9c1), [4](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=b00a2546-689e-4830-9eef-488826ed0f64)) или что с телефоном неудобно работать ([7](https://play.google.com/store/apps/details?id=com.platonusstudent&reviewId=f97a142d-2eba-4929-b2a3-b54aca0175ba)). Несколько человек пишут, что раньше было лучше.

**Что хвалят.** Из 47 отзывов на пять звёзд почти все без объяснений. Где причина есть, это удобный просмотр своих оценок и то, что всё собрано в одном месте.

## 4. Выводы для экранов

1. **Вход не чаще, чем требует сессия.** Предел в API 90 дней, повторно просим войти, только если сессия истекла или отозвана, и пишем почему.
2. **Ошибка сервера не стирает экран.** Показываем прошлые данные и «Обновлено в 09:40», а не бесконечную загрузку.
3. **Нет связи и неверный пароль это разные сообщения.** В отзывах люди вводят верный пароль и видят, что он неверный.
4. **Поля входа дружат с менеджером паролей.** На Android и iOS проверяем автозаполнение до сдачи `M1`.
5. **Код из SMS не теряется.** Человек ушёл в сообщения и вернулся на тот же шаг.
6. **«Назад» проверяем на каждом экране Android,** кнопкой и жестом.
7. **Первый экран отвечает на два вопроса:** где следующая пара и что с оценками.
8. **Если появится отметка по QR:** сразу показываем «Отмечено, 10:04», храним отметку при обрыве связи и даём оспорить пропуск.

## 5. Берём / не берём

| Берём | Почему |
| :--- | :--- |
| Кэш последних оценок и расписания | главная жалоба, и бьёт она в сессию |
| Долгую сессию и вход по биометрии после него | о биометрии просят прямо, на повторный вход жалуются чаще всего |
| Страницу «что сейчас не работает» | в сбой часть людей пишет вопросы прямо в отзывы |
| Ответы на отзывы | сейчас ответ получил один автор из 277 |

| Не берём | Почему |
| :--- | :--- |
| Музыку, ленту, магазины, рекламу | самая «полезная» жалоба года |
| Вход по номеру телефона как единственный | SMS не приходит, и человек остаётся без оценок |
| Сравнение с Platonus в рекламе Nova | отзывы недовольных это не статистика, и это чужая репутация |

## 6. Что меняет в планах

Предложения лиду, в этом PR код и планы не трогаем.

- **Кэш:** стоит в `M8` (`MVP+1`). Предлагаем простой вариант, последние оценки и расписание, перенести в `M2` и `M3`.
- **Биометрия:** `ASM3` тоже `MVP+1`. До пилота хватит долгой сессии, менять порядок не просим.
- **`M1`:** добавить в критерий автозаполнение, возврат из SMS и разные тексты для «нет связи» и «неверный пароль».
- **`M0`:** добавить в критерий системную кнопку «Назад».
- **Нагрузка:** вход и оценки проверить под пиком сессии, это зона Ken-1.

## 7. Чего не проверили

- Само приложение: не ставили и не входили, судим только по отзывам.
- Причины сбоев и слова о взломе: есть лишь утверждения авторов.
- Роль автора: отзыва, явно написанного преподавателем, не нашли.
- Группы размечал один читатель. Часть коротких отзывов можно отнести иначе, поэтому доли примерные.
- App Store: это REF-091.

## 8. Лицензии

Тексты отзывов принадлежат авторам. В репозитории только пересказ, числа и ссылки.
