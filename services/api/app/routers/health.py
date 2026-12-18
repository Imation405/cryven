from typing import Literal

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from sqlalchemy import text

from ..config import API_VERSION, get_settings
from ..db import engine_for
from ..schemas.common import Model

router = APIRouter(tags=["служебное"])


class Health(Model):
    status: Literal["ok", "degraded"]
    version: str
    db: Literal["ok", "unavailable", "unconfigured"]


@router.get("/v1/health", response_model=Health, responses={503: {"model": Health, "description": "База недоступна"}})
def health() -> Health | JSONResponse:
    """Жив ли сервис и доступна ли база. Без авторизации."""
    url = get_settings().database_url
    if url is None:
        return Health(status="ok", version=API_VERSION, db="unconfigured")
    try:
        with engine_for(url).connect() as conn:
            conn.execute(text("select 1"))
    except Exception:  # noqa: BLE001 — любая ошибка соединения означает «база недоступна»
        h = Health(status="degraded", version=API_VERSION, db="unavailable")
        return JSONResponse(h.model_dump(), status_code=503)
    return Health(status="ok", version=API_VERSION, db="ok")
