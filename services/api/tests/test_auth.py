"""Вход: гость, e-mail, перенос гостя, токены (A1.5)."""

from datetime import timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import security
from app.models import AuthSession, UserAccount

from .conftest import DEVICE, bearer, needs_db, new_guest

pytestmark = needs_db
EMAIL = {"email": "Anya@Example.com", "password": "secret-pass-1", "device": DEVICE}


def register(c: TestClient, headers: dict[str, str] | None = None, **over: Any) -> dict[str, Any]:
    r = c.post("/v1/auth/email/register", json={**EMAIL, **over}, headers=headers or {})
    assert r.status_code == 201, r.text
    return r.json()


def login(c: TestClient, headers: dict[str, str] | None = None, **over: Any):  # noqa: ANN201
    return c.post("/v1/auth/email/login", json={**EMAIL, **over}, headers=headers or {})


def shift_clock(monkeypatch: pytest.MonkeyPatch, delta: timedelta) -> None:
    t = security.now() + delta
    monkeypatch.setattr(security, "now", lambda: t)


def test_guest(api: TestClient) -> None:
    r = api.post("/v1/auth/guest", json={"device": DEVICE})
    assert r.status_code == 201
    body = r.json()
    assert (body["created"], body["merged_guest"], body["user"]["is_guest"], body["user"]["identities"]) == (True, False, True, [])
    t = body["tokens"]
    assert t["access_token"].startswith("cva_") and t["refresh_token"].startswith("cvr_")
    assert (t["access_expires_in_s"], t["refresh_expires_in_s"]) == (900, 180 * 86400)
    me = api.get("/v1/me", headers=bearer(t)).json()
    assert (me["id"], me["locale"], me["timezone"]) == (body["user"]["id"], "ru", "Asia/Tashkent")


@pytest.mark.parametrize("headers", [{}, {"Authorization": "Bearer cva_nope"}, {"Authorization": "Basic abc"}])
def test_bad_or_missing_token(api: TestClient, headers: dict[str, str]) -> None:
    r = api.get("/v1/me", headers=headers)
    assert (r.status_code, r.json()["error"]["code"], r.headers["www-authenticate"]) == (401, "unauthorized", "Bearer")


def test_access_token_expires(api: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    t = new_guest(api)
    shift_clock(monkeypatch, timedelta(minutes=16))
    r = api.get("/v1/me", headers=bearer(t))
    assert (r.status_code, r.json()["error"]["code"]) == (401, "token_expired")


def test_register_and_login(api: TestClient) -> None:
    body = register(api, display_name="Аня")
    assert body["created"] is True
    assert (body["user"]["email"], body["user"]["display_name"], body["user"]["identities"]) == ("anya@example.com", "Аня", ["email"])
    r = login(api, email="ANYA@example.COM")
    assert r.status_code == 200 and r.json()["user"]["id"] == body["user"]["id"] and r.json()["created"] is False


@pytest.mark.parametrize("over", [{"password": "wrong-pass-1"}, {"email": "nobody@example.com"}])
def test_login_failure_does_not_tell_which(api: TestClient, over: dict[str, str]) -> None:
    register(api)
    r = login(api, **over)
    assert (r.status_code, r.json()["error"]["code"]) == (401, "invalid_credentials")


def test_email_taken(api: TestClient) -> None:
    register(api)
    r = api.post("/v1/auth/email/register", json={**EMAIL, "email": "anya@EXAMPLE.com"})
    assert (r.status_code, r.json()["error"]["code"]) == (409, "email_taken")


def test_guest_upgrades_by_register(api: TestClient) -> None:
    g = new_guest(api)
    guest_id = api.get("/v1/me", headers=bearer(g)).json()["id"]
    body = register(api, headers=bearer(g))
    assert (body["user"]["id"], body["user"]["is_guest"], body["created"], body["merged_guest"]) == (guest_id, False, False, False)
    assert api.get("/v1/me", headers=bearer(g)).status_code == 401  # сессия гостя закрыта
    assert api.get("/v1/me", headers=bearer(body["tokens"])).json()["id"] == guest_id


def test_guest_merges_into_existing_account(api: TestClient, db: Session) -> None:
    owner = register(api)
    g = new_guest(api)
    guest_id = api.get("/v1/me", headers=bearer(g)).json()["id"]
    api.put("/v1/me/goals", json={"goal": "ccna", "daily_minutes": 15}, headers=bearer(g))
    r = login(api, headers=bearer(g))
    assert (r.status_code, r.json()["merged_guest"], r.json()["user"]["id"]) == (200, True, owner["user"]["id"])
    assert api.get("/v1/me/goals", headers=bearer(r.json()["tokens"])).json()["goal"] == "ccna"  # цели гостя перенесены
    assert api.get("/v1/me", headers=bearer(g)).status_code == 401
    assert db.get(UserAccount, guest_id).deleted_at is not None  # type: ignore[union-attr]


def test_merge_keeps_account_goals(api: TestClient) -> None:
    owner = register(api)
    api.put("/v1/me/goals", json={"goal": "job", "daily_minutes": 30}, headers=bearer(owner["tokens"]))
    g = new_guest(api)
    api.put("/v1/me/goals", json={"goal": "ccna", "daily_minutes": 15}, headers=bearer(g))
    tokens = login(api, headers=bearer(g)).json()["tokens"]
    assert api.get("/v1/me/goals", headers=bearer(tokens)).json()["goal"] == "job"


def test_login_with_invalid_token_is_rejected(api: TestClient) -> None:
    register(api)
    r = login(api, headers={"Authorization": "Bearer cva_lost"})
    assert (r.status_code, r.json()["error"]["code"]) == (401, "unauthorized")


def test_login_rehashes_old_password(api: TestClient, db: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    uid = register(api)["user"]["id"]
    monkeypatch.setattr(security, "SCRYPT_N", 2**5)
    assert login(api).status_code == 200
    assert db.get(UserAccount, uid).password_hash.startswith("scrypt$32$")  # type: ignore[union-attr]


def refresh(c: TestClient, token: str):  # noqa: ANN201
    return c.post("/v1/auth/refresh", json={"refresh_token": token})


def test_refresh_rotates(api: TestClient) -> None:
    t1 = new_guest(api)
    r = refresh(api, t1["refresh_token"])
    assert r.status_code == 200
    t2 = r.json()
    assert t2["refresh_token"] != t1["refresh_token"]
    assert api.get("/v1/me", headers=bearer(t2)).status_code == 200
    assert api.get("/v1/me", headers=bearer(t1)).status_code == 401
    assert refresh(api, t2["refresh_token"]).status_code == 200


def test_refresh_retry_within_grace(api: TestClient) -> None:
    t1 = new_guest(api)
    t2 = refresh(api, t1["refresh_token"]).json()  # ответ «потерялся»
    t3 = refresh(api, t1["refresh_token"])
    assert t3.status_code == 200
    assert api.get("/v1/me", headers=bearer(t3.json())).status_code == 200
    assert refresh(api, t2["refresh_token"]).json()["error"]["code"] == "invalid_refresh"  # потерянная пара не действует


def test_refresh_reuse_after_grace_revokes_session(api: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    t1 = new_guest(api)
    t2 = refresh(api, t1["refresh_token"]).json()
    shift_clock(monkeypatch, timedelta(minutes=3))
    r = refresh(api, t1["refresh_token"])
    assert (r.status_code, r.json()["error"]["code"]) == (401, "refresh_reused")
    assert refresh(api, t2["refresh_token"]).status_code == 401  # и у «настоящего» владельца — тоже: войти заново


def test_refresh_expired_and_unknown(api: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    t = new_guest(api)
    assert refresh(api, "cvr_unknown").json()["error"]["code"] == "invalid_refresh"
    shift_clock(monkeypatch, timedelta(days=181))
    r = refresh(api, t["refresh_token"])
    assert (r.status_code, r.json()["error"]["code"]) == (401, "invalid_refresh")


def test_logout(api: TestClient, db: Session) -> None:
    t = new_guest(api)
    assert api.post("/v1/auth/logout", json={"refresh_token": t["refresh_token"]}).status_code == 204
    assert api.get("/v1/me", headers=bearer(t)).status_code == 401
    assert refresh(api, t["refresh_token"]).status_code == 401
    assert api.post("/v1/auth/logout", json={"refresh_token": "cvr_whatever"}).status_code == 204
    assert db.scalars(select(AuthSession.revoked_at)).one() is not None


def test_tokens_are_stored_hashed(api: TestClient, db: Session) -> None:
    t = new_guest(api)
    s = db.scalars(select(AuthSession)).one()
    assert t["access_token"] not in (s.access_hash, s.refresh_hash) and t["refresh_token"] not in (s.access_hash, s.refresh_hash)
    assert s.access_hash == security.token_hash(t["access_token"])
