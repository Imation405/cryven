"""Единый формат ошибок: {"error": {"code", "message", "details?"}} (docs/CONTRACTS.md, раздел 2)."""

import logging
import math
import traceback
from datetime import timedelta
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import StatementError
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from .schemas.common import ErrorResponse

log = logging.getLogger("cryven.errors")
APP_DIR = Path(__file__).resolve().parent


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


def describe(e: BaseException) -> str:
    """Необработанная ошибка для лога — без значений (ТЗ 4: логи без персональных данных).

    Текст исключения не пишется: PostgreSQL подставляет в него значения (`Key (email)=(…) already exists`),
    как и многие исключения Python. Пишутся типы, для ошибок базы — SQLSTATE, имена таблицы, столбца и
    ограничения и SQL с плейсхолдерами, и где это случилось — строки нашего кода по цепочке вызовов.
    """
    parts = [type(e).__name__]
    if isinstance(e, StatementError):
        orig = e.orig
        if orig is not None:
            parts[0] += f" ← {type(orig).__name__}"
            diag = getattr(orig, "diag", None)
            names = [f"SQLSTATE {getattr(orig, 'sqlstate', None)}"] + [
                f"{label} {value}" for label, value in (
                    ("таблица", getattr(diag, "table_name", None)), ("столбец", getattr(diag, "column_name", None)),
                    ("ограничение", getattr(diag, "constraint_name", None))) if value]
            parts.append(", ".join(names))
        if e.statement:
            parts.append("SQL: " + " ".join(e.statement.split())[:300])
    frames = traceback.extract_tb(e.__traceback__)
    ours = [f"{_ours(f)}:{f.lineno} {f.name}" for f in frames if _ours(f)]
    if not ours and frames:  # упало целиком в библиотеке — хотя бы последнее место
        ours = [f"{Path(frames[-1].filename).name}:{frames[-1].lineno} {frames[-1].name}"]
    parts.append("где: " + " → ".join(ours))
    return "; ".join(parts)


def _ours(f: traceback.FrameSummary) -> Path | None:
    """Путь от services/api для строк нашего кода; сам перехватчик (этот файл) — не в счёт."""
    path = Path(f.filename).resolve()
    return path.relative_to(APP_DIR.parent) if path.is_relative_to(APP_DIR) and path != Path(__file__).resolve() else None


class InternalErrors:
    """Необработанная ошибка → 500 `internal_error` в общем формате и одна строка в лог без значений (`describe`).

    Стоит внутри ServerErrorMiddleware Starlette: тот ответил бы текстом «Internal Server Error» и передал бы
    исключение uvicorn, а uvicorn пишет в лог полный текст исключения.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        started = False

        async def tracked(message: Message) -> None:
            nonlocal started
            started = started or message["type"] == "http.response.start"
            await send(message)

        try:
            await self.app(scope, receive, tracked)
        except Exception as e:  # noqa: BLE001 — сюда доходят только необработанные
            log.error("500 %s %s: %s", scope["method"], scope["path"], describe(e))
            if started:  # ответ уже начат — дописать нечего; uvicorn закроет соединение без текста исключения
                raise RuntimeError("ответ прерван необработанной ошибкой") from None
            response = JSONResponse(body("internal_error", "Внутренняя ошибка сервера, повторите позже"), status_code=500)
            await response(scope, receive, send)


def install(app: FastAPI) -> None:
    app.add_middleware(InternalErrors)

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
