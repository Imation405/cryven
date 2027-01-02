import os
from collections.abc import Iterator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

from app import security
from app.main import app

REPO = Path(__file__).resolve().parents[3]
ROOT = Path(__file__).resolve().parents[1]
TEST_DB = os.environ.get("CRYVEN_TEST_DATABASE_URL")
needs_db = pytest.mark.skipif(not TEST_DB, reason="CRYVEN_TEST_DATABASE_URL не задан (см. services/api/README.md)")
TABLES = ("content_versions, content_releases, content_texts, learning_events, lesson_progress, scenario_views, quiz_answers, "
          "trainer_sessions, xp_events, user_streaks, streak_freezes, card_progress, card_reviews, user_goals, auth_sessions, "
          "auth_identities, phone_otps, rate_limits, users")
DEVICE = {"platform": "android", "app_version": "0.1.0"}


@pytest.fixture(autouse=True)
def fast_scrypt(monkeypatch: pytest.MonkeyPatch) -> None:
    """scrypt с боевыми параметрами — 0,4 с на пароль; в тестах важна логика, а не стойкость."""
    monkeypatch.setattr(security, "SCRYPT_N", 2**4)


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.delenv("CRYVEN_DATABASE_URL", raising=False)
    return TestClient(app)


@pytest.fixture
def db(monkeypatch: pytest.MonkeyPatch) -> Iterator[Session]:
    """Тестовая база на последней миграции, все таблицы пустые; API смотрит в неё же."""
    cfg = Config(str(ROOT / "alembic.ini"))
    cfg.attributes["url"] = TEST_DB
    command.upgrade(cfg, "head")
    engine = create_engine(TEST_DB or "")
    with engine.begin() as c:
        c.execute(text(f"TRUNCATE {TABLES} RESTART IDENTITY CASCADE"))
    monkeypatch.setenv("CRYVEN_DATABASE_URL", TEST_DB or "")
    with Session(engine) as s:
        yield s
    engine.dispose()


@pytest.fixture
def api(db: Session) -> TestClient:
    """Клиент без токена, база подключена."""
    return TestClient(app)


def bearer(tokens: dict[str, str]) -> dict[str, str]:
    return {"Authorization": f"Bearer {tokens['access_token']}"}


def new_guest(c: TestClient) -> dict[str, str]:
    r = c.post("/v1/auth/guest", json={"device": DEVICE})
    assert r.status_code == 201, r.text
    return r.json()["tokens"]
