"""Подключение к PostgreSQL и база моделей SQLAlchemy."""

from collections.abc import Iterator
from functools import cache

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import DeclarativeBase, Session

from .config import get_settings
from .errors import ApiError


class Base(DeclarativeBase):
    """Все модели наследуются отсюда; Alembic сверяет миграции с Base.metadata."""


@cache
def engine_for(url: str) -> Engine:
    # timezone=UTC: время из базы приходит в UTC, как обещает контракт (CONTRACTS.md, раздел 2).
    # hide_parameters: в тексте ошибок SQL (он попадает в лог) нет значений — e-mail, телефонов, токенов (ТЗ 4).
    return create_engine(url, pool_pre_ping=True, hide_parameters=True, connect_args={"options": "-c timezone=UTC"})


def get_session() -> Iterator[Session]:
    """Зависимость FastAPI: сессия на запрос."""
    url = get_settings().database_url
    if url is None:
        raise ApiError(503, "db_unavailable", "База не настроена (CRYVEN_DATABASE_URL)")
    with Session(engine_for(url)) as session:
        yield session
