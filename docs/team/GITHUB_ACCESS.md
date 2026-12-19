# Свой вход слотов в GitHub

Инструкция для Ken, примерно 15 минут. Решение 2026-12-18 ([DECISIONS.md](../DECISIONS.md)): сейчас все слоты ходят в GitHub под `Kennurken`, и любой из них может слить в `main`, снять защиту ветки и подтвердить выпуск. До первого выпуска мобилки в `production` (REF-099) у слотов должен быть свой вход без прав admin и без доступа к окружениям.

## Что сейчас (проверено 2026-12-19)

- `Kennurken/nova` — публичный репозиторий **личного** аккаунта, не организации.
- `main` ничем не защищена: ни защиты ветки, ни набора правил. Слить, переписать историю или удалить ветку может любой с правом записи.
- Окружение одно, `copilot`, без правил. Секретов Actions нет. `EXPO_TOKEN` появится с окружением `production` (REF-099).
- Соавтор с записью — `kiyotaka696` (Тёма, [TYOMA.md](TYOMA.md)). Слоты `ken-1` и `ken-2` ходят по входу `gh` на машине: это токен Ken с `repo` и `workflow`.

## Что выбрали и почему

**Fine-grained токен на каждый слот, выпущенный в аккаунте Ken и ограниченный одним репозиторием.**

Бот-аккаунты не подходят, пока репозиторий личный:

- Fine-grained токен другого аккаунта не может писать в личный репозиторий Ken, даже если этот аккаунт соавтор. GitHub прямо называет это ограничением. Остаётся classic-токен с `repo`, а он даёт всё, что может сам аккаунт.
- По условиям GitHub у человека не больше одного бесплатного машинного аккаунта. На `ken-1` и `ken-2` он был бы один общий, и одобрять PR друг друга они всё равно не смогли бы.
- Отдельный аккаунт на каждый слот возможен, только если перенести репозиторий в организацию. Это отдельное решение, к защите не нужно.

Что токен даёт и чего не даёт:

- Слот не может менять настройки репозитория, защиту веток, секреты и окружения, не может подтвердить выпуск. Права самого аккаунта Ken больше токена не расширяют.
- Коммиты и PR по-прежнему подписаны `Kennurken`, одобрить свой PR слот не может. Поэтому набор правил ниже требует зелёный CI, а не одобрение. `gh pr review --request-changes` так и не работает.
- Токен отзывается одной кнопкой и живёт до срока, который ставит Ken.

## Шаги

### 1. Правила для `main` (5 минут)

Без них право записи в `Contents` позволяет слить что угодно мимо CI.

GitHub → `Kennurken/nova` → Settings → Rules → Rulesets → New ruleset → New branch ruleset:

1. Ruleset name: `main`, Enforcement status: **Active**.
2. Bypass list: **пустой**. Ken руками может временно выключить набор правил, токены слотов не могут.
3. Target branches → Add target → **Include default branch**.
4. Отметить:
   - Restrict deletions;
   - Block force pushes;
   - Require a pull request before merging, Required approvals **0**: все PR от одного аккаунта, одобрения требовать нельзя;
   - Require status checks to pass, добавить: `Detect parts`, `JS check`, `API check`, `Tools check`, `Server stack`, `Secret scan`. **Не** добавлять `Web performance budget`: он флапает и на `main`.
5. Create.

Слияние из слота по-прежнему идёт через `gh pr merge` после зелёного CI. Прямой `git push` в `main` будет отклонён.

### 2. Токены (по 3 минуты на слот)

GitHub → аватар → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token. Для каждого слота (`ken-1`, `ken-2`; для `tyoma` только если он не ходит под `kiyotaka696`):

| Поле | Значение |
| :--- | :--- |
| Token name | `nova-slot-<слот>` |
| Expiration | 90 дней, дату в календарь |
| Resource owner | `Kennurken` |
| Repository access | Only select repositories → `Kennurken/nova` |

Repository permissions (всё, чего нет в списке, — **No access**):

| Право | Значение | Зачем |
| :--- | :--- | :--- |
| Contents | Read and write | ветки, коммиты, слияние |
| Pull requests | Read and write | PR, комментарии, `gh pr merge` |
| Issues | Read and write | задачи и комментарии |
| Actions | Read-only | логи CI |
| Commit statuses | Read-only | статус проверок |
| Metadata | Read-only | ставится само |
| Workflows | Read and write **только у `ken-1`** | `ken-1` ведёт трек `D` и правит `.github/workflows/`; у остальных No access |

Обязательно **No access**: Administration, Environments, Secrets, Variables, Deployments, Webhooks.

Токен показывается один раз. Скопировать его сразу в файл из шага 3, в чат и Discord не вставлять.

### 3. Токен на машину слота (1 минута)

```bash
# Mac
printf '%s' 'github_pat_…' > ~/.nova/slots/<слот>/github-token && chmod 600 ~/.nova/slots/<слот>/github-token
# Windows (Git Bash): то же без chmod, NTFS прав POSIX не хранит
```

`run-slot.sh` сам передаёт токен слоту: `gh` получает его через `GH_TOKEN`, а `git` через `gh auth git-credential`, мимо хранилища паролей машины, где лежит личный вход Ken. При запуске в первой строке должно быть `GitHub: свой токен`. Мост Discord этот файл не отправит: из каталога слота наружу выпускается только `inbox`.

### 4. Проверка (2 минуты)

Из слота, запущенного через `run-slot.sh`:

```bash
gh api repos/Kennurken/nova/actions/secrets   # должно быть 403: Resource not accessible by personal access token
gh pr list --limit 1                          # должно работать
```

`gh api repos/Kennurken/nova --jq .permissions` покажет `admin: true`: это права аккаунта `Kennurken`, а не токена. Права токена видны по 403.

### 5. Окружение `production` для Expo (когда появится)

Settings → Environments → `production`:

- Required reviewers: `Kennurken`. Подтвердить выпуск может только сам Ken в браузере: у токенов нет `Deployments`, `Environments` и `Secrets`.
- Deployment branches and tags: Selected branches → `main`.
- `EXPO_TOKEN` класть в секреты окружения, не репозитория.

## Если токен утёк или слот закрыт

Settings → Developer settings → Fine-grained tokens → `nova-slot-<слот>` → Revoke, затем удалить `~/.nova/slots/<слот>/github-token`. Новый токен выпускается по шагу 2. Перед концом срока GitHub присылает письмо.

## Чего это не закрывает

- Сессия, запущенная руками, без `run-slot.sh`, ходит под входом `gh` машины, то есть под полным доступом Ken. Для работы слота — только `run-slot.sh`.
- Чтобы у PR был видимый другой автор и обязательное одобрение, нужна организация и бот-аккаунты. Это решение для Ken после защиты.
