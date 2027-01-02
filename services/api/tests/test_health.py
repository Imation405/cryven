import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import DataError

from app.config import API_VERSION
from app.db import engine_for

from .conftest import TEST_DB, needs_db


def test_without_db(client: TestClient) -> None:
    r = client.get("/v1/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok", "version": API_VERSION, "db": "unconfigured"}


@needs_db
def test_with_db(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CRYVEN_DATABASE_URL", TEST_DB or "")
    r = client.get("/v1/health")
    assert (r.status_code, r.json()["db"]) == (200, "ok")


def test_db_unavailable(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CRYVEN_DATABASE_URL", "postgresql+psycopg://nobody@/nodb?host=/nonexistent-socket-dir")
    r = client.get("/v1/health")
    assert r.status_code == 503
    assert r.json() == {"status": "degraded", "version": API_VERSION, "db": "unavailable"}


@needs_db
def test_sql_errors_do_not_carry_parameters() -> None:
    """Текст ошибки SQL уходит в лог сервера: SQLAlchemy не дописывает в него значения параметров (ТЗ 4)."""
    with pytest.raises(DataError) as e, engine_for(TEST_DB or "").connect() as c:
        c.execute(text("select cast(:bad as integer), :email"), {"bad": "x", "email": "anya@example.com"})
    assert "anya@example.com" not in str(e.value) and "parameters hidden" in str(e.value)
