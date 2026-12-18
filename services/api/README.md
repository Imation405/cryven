# services/api — бэкенд Cryven (поток A)

FastAPI + PostgreSQL + Alembic. Контракт REST v1 описан моделями в `app/schemas/`, а `docs/api/openapi.json`
генерируется из кода. Правила API — `docs/CONTRACTS.md`, раздел 2.

Работают `GET /v1/health`, методы контента (A1.4), вход гостя и по e-mail, токены и профиль (A1.5), синхронизация событий и прогресс (A1.6), карточки FSRS (A1.7). Остальные методы описаны в контракте и отвечают 501
(`x-status: planned`, в `x-task` — задача из `docs/TZ-A-core-server.md`, которая их реализует).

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
app/progress.py        синхронизация: проверка и применение событий, сводка прогресса
app/gamification.py    XP, уровни, серия и заморозки (по образцу Lumo)
app/fsrs.py            FSRS-5 — чистый модуль (перенесён из Lumo, сверен с fsrs-rs)
app/cards.py           оценки карточек, очередь повторения, новые карточки из уроков
migrations/    Alembic; URL базы только из окружения
tests/         контракт, примеры для B, health, миграции, контент, вход, профиль, прогресс, FSRS, карточки
```
