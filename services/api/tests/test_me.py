"""Профиль, цели, удаление аккаунта (A1.5)."""

from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import AuthIdentity, AuthSession, UserAccount

from .conftest import DEVICE, bearer, needs_db, new_guest

pytestmark = needs_db
EMAIL = {"email": "learner@example.com", "password": "secret-pass-1", "device": DEVICE}


@pytest.fixture
def me(api: TestClient) -> TestClient:
    r = api.post("/v1/auth/email/register", json={**EMAIL, "display_name": "Аня"})
    api.headers.update(bearer(r.json()["tokens"]))
    return api


def test_update_profile(me: TestClient) -> None:
    r = me.patch("/v1/me", json={"locale": "uz", "timezone": "Europe/Berlin", "avatar_url": "https://example.com/a.png"})
    assert r.status_code == 200
    assert {k: r.json()[k] for k in ("locale", "timezone", "avatar_url", "display_name")} == {
        "locale": "uz", "timezone": "Europe/Berlin", "avatar_url": "https://example.com/a.png", "display_name": "Аня"}
    assert me.patch("/v1/me", json={"display_name": None}).json()["display_name"] is None
    assert me.get("/v1/me").json()["locale"] == "uz"


@pytest.mark.parametrize(
    ("patch", "field"),
    [({"timezone": "Mars/Olympus"}, "timezone"), ({"timezone": "../etc/passwd"}, "timezone"), ({"locale": None}, "locale"),
     ({"avatar_url": "http://example.com/a.png"}, "avatar_url"), ({"locale": "de"}, "locale"), ({"is_guest": True}, "is_guest")],
)
def test_update_profile_validation(me: TestClient, patch: dict[str, Any], field: str) -> None:
    r = me.patch("/v1/me", json=patch)
    assert r.status_code == 422
    assert ["body", field] in [e["loc"][:2] for e in r.json()["error"]["details"]["errors"]]


def test_goals(me: TestClient) -> None:
    r = me.get("/v1/me/goals")
    assert (r.status_code, r.json()["error"]["code"]) == (404, "goals_not_set")
    goals = {"goal": "ccna", "track": "basics", "exam_date": "2027-06-01", "daily_minutes": 30, "level_estimate": 40}
    assert me.put("/v1/me/goals", json=goals).json() == goals
    assert me.get("/v1/me/goals").json() == goals
    me.put("/v1/me/goals", json={"goal": "understand", "daily_minutes": 5})
    assert me.get("/v1/me/goals").json() == {"goal": "understand", "track": None, "exam_date": None, "daily_minutes": 5, "level_estimate": None}
    assert me.put("/v1/me/goals", json={"goal": "ccna", "daily_minutes": 20}).status_code == 422


def test_delete_account(me: TestClient, db: Session) -> None:
    uid = me.get("/v1/me").json()["id"]
    me.put("/v1/me/goals", json={"goal": "ccna", "daily_minutes": 15})
    assert me.delete("/v1/me").status_code == 204
    assert me.get("/v1/me").status_code == 401
    u = db.get(UserAccount, uid)
    assert u is not None and u.deleted_at is not None
    assert (u.email, u.display_name, u.password_hash) == (None, None, None)
    for model in (AuthIdentity, AuthSession):
        assert db.scalar(select(func.count()).select_from(model).where(model.user_id == uid)) == 0
    del me.headers["Authorization"]  # клиент забывает токены удалённого аккаунта
    assert me.post("/v1/auth/email/login", json=EMAIL).status_code == 401
    r = me.post("/v1/auth/email/register", json=EMAIL)  # e-mail свободен снова
    assert r.status_code == 201 and r.json()["user"]["id"] != uid


def test_guest_can_delete_itself(api: TestClient) -> None:
    t = new_guest(api)
    assert api.delete("/v1/me", headers=bearer(t)).status_code == 204
    assert api.get("/v1/me", headers=bearer(t)).status_code == 401
