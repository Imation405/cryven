"""Общее для маршрутов: авторизация и пометка «описано, но ещё не реализовано»."""

from typing import Any

from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

# auto_error=False: отсутствие токена обрабатывается самим методом (401 в формате API, а не 403 FastAPI).
bearer = HTTPBearer(auto_error=False, description="Access-токен из `AuthResponse.tokens`; гость тоже получает токен")
Credentials = HTTPAuthorizationCredentials | None


def planned(task: str, text: str) -> dict[str, Any]:
    """Параметры маршрута для метода, который реализует задача `task` (docs/TZ-A-core-server.md)."""
    return {
        "description": f"{text}\n\n**Статус:** описан в контракте, реализация — {task}; сейчас отвечает 501.",
        "openapi_extra": {"x-status": "planned", "x-task": task},
    }
