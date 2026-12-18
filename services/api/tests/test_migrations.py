"""Миграции применяются и откатываются на чистой тестовой базе; схема совпадает с моделями."""

from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect

from .conftest import TEST_DB, needs_db

ROOT = Path(__file__).resolve().parents[1]


def _config() -> Config:
    cfg = Config(str(ROOT / "alembic.ini"))
    cfg.attributes["url"] = TEST_DB
    return cfg


@needs_db
def test_upgrade_check_downgrade() -> None:
    cfg = _config()
    command.upgrade(cfg, "head")
    command.check(cfg)  # бросает исключение, если модели разошлись с миграциями
    engine = create_engine(TEST_DB or "")
    try:
        assert "alembic_version" in inspect(engine).get_table_names()
        command.downgrade(cfg, "base")
        assert set(inspect(engine).get_table_names()) <= {"alembic_version"}
    finally:
        engine.dispose()
