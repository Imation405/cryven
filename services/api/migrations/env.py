"""Окружение Alembic: URL берётся из CRYVEN_DATABASE_URL (или из config.attributes["url"] в тестах)."""

from alembic import context
from sqlalchemy import create_engine, pool

from app import models  # noqa: F401 — регистрирует таблицы в Base.metadata
from app.config import get_settings
from app.db import Base

config = context.config
target_metadata = Base.metadata


def _url() -> str:
    url = config.attributes.get("url") or get_settings().database_url
    if not url:
        raise RuntimeError("Не задан CRYVEN_DATABASE_URL (пример — services/api/.env.example)")
    return url


def run_offline() -> None:
    context.configure(url=_url(), target_metadata=target_metadata, literal_binds=True, compare_type=True)
    with context.begin_transaction():
        context.run_migrations()


def run_online() -> None:
    engine = create_engine(_url(), poolclass=pool.NullPool)
    with engine.connect() as conn:
        context.configure(connection=conn, target_metadata=target_metadata, compare_type=True)
        with context.begin_transaction():
            context.run_migrations()
    engine.dispose()


if context.is_offline_mode():
    run_offline()
else:
    run_online()
