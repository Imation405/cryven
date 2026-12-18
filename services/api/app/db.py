"""Подключение к PostgreSQL и база моделей SQLAlchemy."""

from functools import cache

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    """Все модели наследуются отсюда; Alembic сверяет миграции с Base.metadata."""


@cache
def engine_for(url: str) -> Engine:
    return create_engine(url, pool_pre_ping=True)
