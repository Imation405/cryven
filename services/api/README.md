# services/api — бэкенд Cryven (поток A)

FastAPI + PostgreSQL + Alembic. Контракт REST v1 описан моделями в `app/schemas/`, а `docs/api/openapi.json`
генерируется из кода. Правила API — `docs/CONTRACTS.md`, раздел 2.

Работают `GET /v1/health`, методы контента (A1.4), вход гостя и по e-mail, токены и профиль (A1.5), вход по телефону (A1.12), через Apple и Google (A1.13), синхронизация событий и прогресс (A1.6), карточки FSRS (A1.7). Реализованы все методы контракта. Метод, который
описан раньше реализации, помечается `x-status: planned` (в `x-task` — задача из `docs/TZ-A-core-server.md`) и отвечает 501.

## Установка

Python 3.12+. Команды выполняются из `services/api`:

```sh
python3 -m venv .venv
.venv/bin/pip install -e '.[dev]'
```

База — локальный PostgreSQL. Нужны две базы: для разработки и для тестов (тесты миграций очищают тестовую).
Адреса — в переменных окружения, пример — `.env.example`. Пароли и адреса серверов в репозиторий не попадают.

```sh
export CRYVEN_DATABASE_URL='postgresql+psycopg://USER@/cryven_dev?host=/var/run/postgresql'
export CRYVEN_TEST_DATABASE_URL='postgresql+psycopg://USER@/cryven_test?host=/var/run/postgresql'
```

Вход по телефону в разработке — `export CRYVEN_SMS_PROVIDER=stub`: SMS никуда не уходит, код виден в логе uvicorn.
Без этой переменной `POST /v1/auth/phone/otp` отвечает 503. Настоящего провайдера пока нет; на боевом сервере
заглушку не включать.

Вход через Apple и Google — `CRYVEN_APPLE_CLIENT_IDS` и `CRYVEN_GOOGLE_CLIENT_IDS` (наши client id через запятую,
см. `.env.example`); без них `POST /v1/auth/oauth/{provider}` отвечает 503. Ключи провайдеров сервер загружает сам.

Лимиты входа считаются по IP клиента (`app/limits.py`). За nginx адрес берётся из `X-Forwarded-For`: uvicorn
доверяет этому заголовку только от адресов из `--forwarded-allow-ips` (по умолчанию `127.0.0.1,::1` — nginx на той
же машине). В nginx нужно `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`, иначе все запросы будут
«с одного адреса» и упрутся в общий лимит. Если nginx на другой машине — добавить его адрес в `--forwarded-allow-ips`.

## Команды

| Что | Команда |
|---|---|
| Запуск (документация — `/docs`) | `.venv/bin/uvicorn app.main:app --reload` |
| Тесты | `.venv/bin/pytest` (без `CRYVEN_TEST_DATABASE_URL` тесты с базой пропускаются, без `node` в PATH — сквозной тест content/ → API) |
| Миграции | `.venv/bin/alembic upgrade head` |
| Загрузить контент | из корня `npm run content:bundle`, затем здесь `.venv/bin/python -m app.content_import ../../dist/content-bundle.json --drafts` (без `--drafts` — только опубликованное) |
| Новая миграция | `.venv/bin/alembic revision --autogenerate -m "что изменилось"` |
| Обновить `docs/api/openapi.json` | `.venv/bin/python -m app.openapi_export` |
| Обновить `openapi.json` и `docs/api/examples/` | `UPDATE_GOLDEN=1 .venv/bin/pytest` |

Тест `test_openapi_json_is_up_to_date` падает, если модели изменились, а `openapi.json` нет.
Изменение API = изменение `openapi.json` в том же PR + запись в журнале `docs/CONTRACTS.md`.
Как пользоваться API (вход, контент, события, коды ошибок) — `docs/api/README.md`.

## Устройство

```
app/schemas/   модели запросов и ответов — это и есть контракт
app/routers/   маршруты /v1/...; planned(...) помечает ещё не реализованные
app/errors.py  единый формат ошибок {"error": {"code", "message", "details?"}}
app/models.py  таблицы SQLAlchemy: контент (A1.4), дальше — пользователи и прогресс
app/content_import.py  импорт пакета контента: что видно, версии, тексты
app/content_store.py   чтение контента для API (текущий релиз держится в памяти)
app/security.py        пароли (scrypt) и токены — только стандартная библиотека
app/accounts.py        проверка токена, сессии, перенос гостя, удаление аккаунта
app/phone_otp.py       коды входа по SMS: выдача, лимиты отправок и попыток, проверка
app/sms.py             провайдер SMS за интерфейсом; заглушка stub — для разработки (CRYVEN_SMS_PROVIDER)
app/oidc.py            проверка ID-токенов Apple и Google: RS256, JWKS с кешем, iss/aud/сроки/nonce
app/limits.py          лимиты запросов: по IP на вход, по e-mail на неверные пароли, общий на SMS
app/progress.py        синхронизация: проверка и применение событий, сводка прогресса
app/gamification.py    XP, уровни, серия и заморозки (по образцу Lumo)
app/fsrs.py            FSRS-5 — чистый модуль (перенесён из Lumo, сверен с fsrs-rs)
app/cards.py           оценки карточек, очередь повторения, новые карточки из уроков
migrations/    Alembic; URL базы только из окружения
tests/         контракт, примеры для B, health, миграции, контент, вход, телефон, Apple/Google, лимиты, профиль, прогресс, FSRS, карточки
```
