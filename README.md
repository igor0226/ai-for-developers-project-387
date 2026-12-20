# Календарь звонков (продолжение)

[![hexlet-check](https://github.com/igor0226/ai-for-developers-project-387/actions/workflows/hexlet-check.yml/badge.svg)](https://github.com/igor0226/ai-for-developers-project-387/actions)

Интеграция работы агентов в GitHub-проект Хекслета. Приложение календаря звонков перенесено из [первого проекта](https://github.com/igor0226/ai-for-developers-project-386) и теперь находится в корне этого репозитория.

Учебный проект: https://ru.hexlet.io/programs/ai-for-developers

Исходная спецификация: https://files.hexlet.app/a/2ipc5m

Словарь и решения сохранены в [GLOSSARY.md](GLOSSARY.md) и [`docs/adr/`](docs/adr/). Оригиналы решений первого проекта: [ADR 0001 — лендинг перед сценарием бронирования](https://github.com/igor0226/ai-for-developers-project-386/blob/main/docs/adr/0001-landing-page-precedes-booking-flow.md) и [ADR 0002 — публичный URL владельца](https://github.com/igor0226/ai-for-developers-project-386/blob/main/docs/adr/0002-public-owner-url-admin-access.md).

## Публичный стенд

[Открыть приложение](https://ai-for-developers-project-386-r7vb.onrender.com/)

## Стек

- Frontend: React, TypeScript, Vite, pnpm, shadcn/ui
- Backend: Java 25, Spring Boot, Gradle, JUnit
- Линтеры и форматирование: Oxlint, Oxfmt, Checkstyle
- Окружение: mise, Pitchfork daemons, hk
- API: TypeSpec → OpenAPI 3.1 → TypeScript SDK (`@hey-api/openapi-ts`)

## Установка

Предварительно установите [mise](https://mise.jdx.dev/installing-mise.html).

```bash
git clone https://github.com/igor0226/ai-for-developers-project-387.git
cd ai-for-developers-project-387
mise trust
mise install --locked
```

## Использование

После установки mise-хук установит JavaScript-зависимости. При необходимости повторите установку вручную:

```bash
mise run install
```

Запустить frontend и backend как фоновые процессы:

```bash
mise daemons start
```

Проверить состояние и остановить процессы:

```bash
mise daemons ls
mise daemons stop
```

Полная проверка проекта:

```bash
mise run check
```

Доступны и отдельные задачи: `mise run lint`, `mise run typecheck`, `mise run test`, `mise run build`, `mise run format`, `mise run generate`.

### Параллельная работа в Git worktree

В основной рабочей копии фронтенд использует порт `5173`, бэкенд — `8081`. Для связанных worktree mise рассчитывает пару портов и передаёт её приложению и проверкам. Запускайте `mise run check` в каждом worktree. Текущие порты покажет `mise daemons ls --json`.

Если порт занят или нужен конкретный номер, скопируйте нужную секцию `[daemons.frontend]` или `[daemons.backend]` из `mise.toml` в `mise.local.toml` в этом worktree и замените `port` на свободный номер, например `port = 15173` для фронтенда или `port = 18081` для бэкенда. Git игнорирует `mise.local.toml`. Для уже запущенных процессов после смены портов выполните `mise daemons restart` в том же worktree.

## Настройка Mapbox

Подбор мест рядом использует два независимых токена Mapbox. Оба необязательны: без них приложение продолжает работать, бронирование доступно, а шаг выбора места и карта показывают понятные сообщения о деградации. Пример файла окружения — [`.env.example`](.env.example).

| Переменная | Где используется | Когда читается |
| --- | --- | --- |
| `MAPBOX_ACCESS_TOKEN` | backend: Search Box API и reverse-geocoding | в runtime |
| `MAPBOX_BASE_URL` | backend: необязательный базовый URL Mapbox API (по умолчанию `https://api.mapbox.com`); в тестах и E2E указывает на локальный стаб | в runtime |
| `VITE_MAPBOX_ACCESS_TOKEN` | frontend: публичный токен Mapbox GL JS | при сборке Vite |

### Локальный запуск

Скопируйте пример в корневой `.env.local`:

```bash
cp .env.example .env.local
```

Vite читает `VITE_MAPBOX_ACCESS_TOKEN` из корневого `.env.local` (также можно задать переменную окружения через mise). После изменения значения перезапустите frontend-сервер, потому что токен подставляется при сборке/запуске Vite.

Backend читает `MAPBOX_ACCESS_TOKEN` из окружения процесса в runtime. Экспортируйте переменную перед запуском или добавьте её в игнорируемый `mise.local.toml`:

```toml
[env]
MAPBOX_ACCESS_TOKEN = "pk..."
```

После изменения `MAPBOX_ACCESS_TOKEN` перезапустите backend. Значения из `.env.local` автоматически попадают только во frontend (Vite), поэтому для backend токен нужно задать в окружении или `mise.local.toml`.

### Docker

Сборка образа принимает необязательный аргумент `VITE_MAPBOX_ACCESS_TOKEN` и встраивает его в статическую сборку frontend:

```bash
docker build \
  --build-arg VITE_MAPBOX_ACCESS_TOKEN="pk..." \
  --tag calendar-booking .
```

Runtime получает серверный токен через переменную окружения `MAPBOX_ACCESS_TOKEN`. Для тестовых сценариев базовый URL Mapbox API можно переопределить через `MAPBOX_BASE_URL`:

```bash
docker run --publish 8080:8080 \
  -e MAPBOX_ACCESS_TOKEN="pk..." \
  calendar-booking
```

Без аргумента сборки и `-e` контейнер запускается без токенов: бронирование работает, поиск мест возвращает недоступность, а карта не инициализируется.

### CI, E2E и деплой

`mise run check`, CI и Playwright E2E не требуют реальных токенов Mapbox и не обращаются к внешнему Mapbox. Перед запуском Playwright задача `mise run e2e` собирает исполняемый Spring Boot jar. Приложение, запущенное локальными демонами mise или в CI Docker, остаётся без токенов Mapbox, поэтому сценарий недоступности поиска мест проверяет настоящий ответ `503 PLACES_UNAVAILABLE`.

Позитивный сценарий сам поднимает локальный HTTP-стаб Mapbox (`e2e/mapboxTestStub.ts`) и отдельный процесс backend из собранного jar с тестовым `MAPBOX_ACCESS_TOKEN` и `MAPBOX_BASE_URL`, указывающим на стаб. Запросы браузера к `/api/**` в этом сценарии проксируются в запущенный тестом backend, поэтому поиск мест, бронирование и просмотр встреч владельцем проходят через настоящий backend-эндпоинт `/api/v1/guest/places`. Геолокация браузера подменяется, а внешние запросы к Mapbox блокируются.

Для деплоя задайте `MAPBOX_ACCESS_TOKEN` в окружении runtime-сервиса, а `VITE_MAPBOX_ACCESS_TOKEN` — при сборке frontend-артефакта или Docker-образа. Реальные секреты в CI не нужны и в репозитории не хранятся.

## GitHub-агент OpenCode

Workflow [`.github/workflows/opencode.yml`](.github/workflows/opencode.yml) запускает OpenCode по новым комментариям (`types: [created]`):

- `issue_comment` — комментарий к issue или pull request;
- `pull_request_review_comment` — комментарий к строке diff.

Чтобы вызвать агента, добавьте `/opencode` или `/oc` в текст комментария. Workflow пропускает ботов и запускается только для авторов с ролью `OWNER`, `MEMBER` или `COLLABORATOR`; pull request из fork пропускаются.

OpenCode помогает выполнить запрос по коду репозитория и при необходимости создать ветку и pull request. Используемая модель — `opencode/deepseek-v4.1-flash`: параметр `--model` задаёт для этого запуска и провайдера, и модель в формате `провайдер/модель`.

Ответ агента появляется в исходном обсуждении issue или pull request. Изменения кода и созданный pull request можно посмотреть в репозитории; результаты CI — во вкладке **Checks** pull request.

### Автоматический триаж новых issues

Workflow [`.github/workflows/issue-triage.yml`](.github/workflows/issue-triage.yml) запускает OpenCode только при открытии нового issue. Он сохраняет существующую category label (`bug`/`enhancement`) или определяет её, затем добавляет `needs-triage` либо `needs-info`. Для `needs-info` агент оставляет комментарий с конкретными вопросами и пометкой об ИИ. Состояния `ready-for-agent`, `ready-for-human` и `wontfix` остаются для ручного триажа.

Issues с уже выставленной triage state label, от GitHub-ботов или с origin label `agent-created` пропускаются. Навыки `/to-tickets`, `/to-spec` и `/wayfinder` добавляют эту метку и скрытый маркер `<!-- agent-created -->` в тело issue при создании. Маркер в теле нужен, потому что `gh issue create --label` может добавить label уже после события `opened`. Модель получает issue как недоверенные данные и не имеет права выполнять shell-команды или менять файлы; workflow проверяет ответ перед публикацией labels и комментария.

Для работы нужны repository secret `OPENCODE_API_KEY` и GitHub Actions permission `issues: write`.

### Ежедневный Lighthouse-аудит production

Workflow [`.github/workflows/lighthouse-audit.yml`](.github/workflows/lighthouse-audit.yml) запускается по расписанию в 09:00 UTC и вручную через `workflow_dispatch`. Он разогревает production-стенд HTTP-запросом с ожиданием 60 секунд, затем запускает Lighthouse для публичных маршрутов `/`, `/booking`, `/owner`, `/owner/availability`, `/owner/meeting-types` и `/owner/bookings` по категориям Performance, Accessibility, Best Practices и SEO. Проверка только загружает страницы и ничего не меняет в production.

HTML- и JSON-отчёты каждого запуска сохраняются артефактом на 30 дней. Read-only анализ OpenCode получает текущие отчёты и открытые issues с меткой `lighthouse-audit`; отдельный publisher проверяет структурированный результат и публикует новые findings одной issue, повторные — комментариями к открытым audit issues, а исчезнувшие findings — комментарием без автоматического закрытия. При сбое Lighthouse или анализа publisher создаёт issue о сбое либо комментирует уже открытую issue о сбое со ссылкой на запуск и доступной диагностикой. Автоматические issues получают метки `lighthouse-audit` и `agent-created` и маркер `<!-- agent-created -->`. Для работы нужны repository secret `OPENCODE_API_KEY` и permission `issues: write` для job публикации.

### Хранение данных

Приложение пока не использует постоянную базу данных. Расписание, типы встреч и бронирования хранятся только в памяти backend и удаляются при остановке или перезапуске приложения.

### Сценарий работы

В приложении есть один заранее заданный владелец календаря. Он задаёт расписание доступности, создаёт типы встреч и просматривает предстоящие встречи. Гость без регистрации выбирает тип встречи и свободный слот на ближайшие 14 дней и бронирует встречу. Один слот можно занять только один раз; после бронирования встреча появляется в списке владельца.

## О Хекслете

[Хекслет](https://ru.hexlet.io/) — школа программирования с практикой, поддержкой наставников и учебными проектами, которые остаются в резюме.

<details>
<summary>Автоматические тесты Хекслета</summary>

Тесты запускаются на каждый коммит. За них отвечает `.github/workflows/hexlet-check.yml` — не удаляйте и не переименовывайте этот файл или репозиторий.

</details>
