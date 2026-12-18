import pytest
from fastapi.testclient import TestClient

from app.config import API_VERSION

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
