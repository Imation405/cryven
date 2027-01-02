"""Единый формат ошибок: {"error": {"code", "message", "details?"}} (docs/CONTRACTS.md, раздел 2)."""

import math
from datetime import timedelta
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from .schemas.common import ErrorResponse


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, details: dict[str, Any] | None = None,
                 headers: dict[str, str] | None = None):
        super().__init__(message)
        self.status, self.code, self.message, self.details, self.headers = status, code, message, details, headers


def body(code: str, message: str, details: dict[str, Any] | None = None) -> dict[str, Any]:
    err: dict[str, Any] = {"code": code, "message": message}
    if details is not None:
        err["details"] = details
    return {"error": err}


def seconds(d: timedelta) -> int:
    """Секунды ожидания для Retry-After: вверх до целого, не меньше 0."""
    return max(0, math.ceil(d.total_seconds()))


def too_many(code: str, message: str, wait: timedelta, status: int = 429) -> ApiError:
    """Ошибка лимита: сколько ждать — в details.retry_after_s и в заголовке Retry-After."""
    s = seconds(wait)
    return ApiError(status, code, message, details={"retry_after_s": s}, headers={"Retry-After": str(s)})


def not_implemented(task: str) -> ApiError:
    return ApiError(501, "not_implemented", f"Метод описан в контракте, реализация — задача {task}")


DESCRIPTIONS = {
    400: "Неверный запрос",
    401: "Нет токена или он недействителен",
    403: "Нет доступа",
    404: "Не найдено",
    409: "Конфликт (например, такой e-mail уже занят)",
    422: "Тело или параметры не прошли проверку; `details.errors` — список ошибок по полям",
    429: "Слишком часто; см. заголовок Retry-After",
    501: "Описано в контракте, ещё не реализовано",
    503: "Сервис временно недоступен",
}


def responses(*codes: int) -> dict[int | str, dict[str, Any]]:
    """Описание ошибок для OpenAPI. 422 есть всегда — вместо стандартной схемы FastAPI."""
    return {c: {"model": ErrorResponse, "description": DESCRIPTIONS[c]} for c in sorted({*codes, 422})}


def install(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def _api(_: Request, e: ApiError) -> JSONResponse:
        return JSONResponse(body(e.code, e.message, e.details), status_code=e.status, headers=e.headers)

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, e: RequestValidationError) -> JSONResponse:
        errors = [{"loc": list(x["loc"]), "msg": x["msg"], "type": x["type"]} for x in e.errors()]
        return JSONResponse(body("validation_error", "Запрос не прошёл проверку", {"errors": errors}), status_code=422)

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, e: StarletteHTTPException) -> JSONResponse:
        code = {404: "not_found", 405: "method_not_allowed"}.get(e.status_code, f"http_{e.status_code}")
        return JSONResponse(body(code, str(e.detail)), status_code=e.status_code, headers=getattr(e, "headers", None))
