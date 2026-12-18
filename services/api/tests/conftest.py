import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app

REPO = Path(__file__).resolve().parents[3]
TEST_DB = os.environ.get("CRYVEN_TEST_DATABASE_URL")
needs_db = pytest.mark.skipif(not TEST_DB, reason="CRYVEN_TEST_DATABASE_URL не задан (см. services/api/README.md)")


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.delenv("CRYVEN_DATABASE_URL", raising=False)
    return TestClient(app)
