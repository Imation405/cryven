"""Приложение FastAPI. Запуск: uvicorn app.main:app (из services/api)."""

import json
import re
from typing import Any

from fastapi import FastAPI

from . import errors
from .config import API_VERSION
from .routers import auth, content, health, me, progress

DESCRIPTION = """API Cryven, контракт v1 (черновик). Описание правил — `docs/CONTRACTS.md`, раздел 2.

- Все ответы и ошибки — JSON; ошибка: `{"error": {"code", "message", "details?"}}`.
- Авторизация — `Authorization: Bearer <access_token>`; токен есть и у гостя (`POST /v1/auth/guest`).
- Контент ссылается на сущности по строковым id; формат контента — TypeScript-типы `@cryven/content-schema`
  и `@cryven/netsim` (поле `x-ts-type` в схемах).
- Методы с `x-status: planned` описаны, но ещё не реализованы (отвечают 501); в `x-task` — задача, которая их реализует.
"""


def _prune_schemas(spec: dict[str, Any]) -> dict[str, Any]:
    """Убирает схемы, на которые никто не ссылается (FastAPI оставляет скрытые SkipJsonSchema-модели)."""
    schemas = spec.get("components", {}).get("schemas", {})
    ref = re.compile(r'"#/components/schemas/([^"]+)"')
    used: set[str] = set()
    todo = set(ref.findall(json.dumps(spec["paths"])))
    while todo:
        name = todo.pop()
        if name not in used and name in schemas:
            used.add(name)
            todo |= set(ref.findall(json.dumps(schemas[name])))
    for name in set(schemas) - used:
        del schemas[name]
    return spec


def create_app() -> FastAPI:
    app = FastAPI(title="Cryven API", version=API_VERSION, description=DESCRIPTION)
    errors.install(app)
    for r in (health.router, auth.router, me.router, content.router, progress.router):
        app.include_router(r)

    generate = app.openapi

    def openapi() -> dict[str, Any]:
        if app.openapi_schema is None:
            app.openapi_schema = _prune_schemas(generate())
        return app.openapi_schema

    app.openapi = openapi  # type: ignore[method-assign]
    return app


app = create_app()
