"""Лимиты запросов (A1.14): по IP, по e-mail на неверные пароли, общий лимит SMS."""

import re
from collections.abc import Iterator
from datetime import timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session
from starlette.requests import Request

from app import limits, security
from app.main import app
from app.models import RateLimit
from app.sms import STUB_OUTBOX

from .conftest import DEVICE, needs_db

PASSWORD = "secret-pass-1"


class Clock:
    def __init__(self, monkeypatch: pytest.MonkeyPatch) -> None:
        self.t = security.now()
        monkeypatch.setattr(security, "now", lambda: self.t)

    def shift(self, **kw: float) -> None:
        self.t += timedelta(**kw)


@pytest.fixture
def clock(monkeypatch: pytest.MonkeyPatch) -> Clock:
    return Clock(monkeypatch)


def from_ip(ip: str) -> TestClient:
    return TestClient(app, client=(ip, 50000))


def small(monkeypatch: pytest.MonkeyPatch, name: str, limit: int, minutes: float = 60) -> None:
    monkeypatch.setitem(limits.RULES, name, limits.Rule(limit, timedelta(minutes=minutes)))


def error(r: Any) -> tuple[int, str]:
    return r.status_code, r.json()["error"]["code"]


def guest(c: TestClient):  # noqa: ANN201
    return c.post("/v1/auth/guest", json={"device": DEVICE})


# ---------- адрес клиента ----------


def request_from(host: str | None) -> Request:
    return Request({"type": "http", "client": (host, 1) if host is not None else None, "headers": []})


@pytest.mark.parametrize(("host", "key"), [
    ("203.0.113.7", "203.0.113.7"),
    ("2001:db8:1:2:aaaa::1", "2001:db8:1:2::/64"),
    ("2001:db8:1:2:ffff:ffff:ffff:fffe", "2001:db8:1:2::/64"),  # та же /64 — тот же счётчик
    ("::ffff:203.0.113.7", "203.0.113.7"),  # IPv4 внутри IPv6 — как IPv4
    ("testclient", "testclient"),
    (None, "unknown"),
])
def test_client_ip(host: str | None, key: str) -> None:
    assert limits.client_ip(request_from(host)) == key


# ---------- по IP ----------


@needs_db
def test_ip_limit_and_window(api: TestClient, clock: Clock, monkeypatch: pytest.MonkeyPatch) -> None:
    small(monkeypatch, "guest", 3)
    c = from_ip("203.0.113.7")
    for _ in range(3):
        assert guest(c).status_code == 201
    clock.shift(minutes=20)
    r = guest(c)
    assert error(r) == (429, "rate_limited")
    assert r.json()["error"]["details"] == {"retry_after_s": 40 * 60} and r.headers["retry-after"] == "2400"
    assert guest(from_ip("203.0.113.8")).status_code == 201  # у другого адреса свой счётчик
    clock.shift(minutes=40)
    assert guest(c).status_code == 201  # окно прошло


@needs_db
def test_ipv6_neighbours_share_limit(api: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    small(monkeypatch, "guest", 1)
    assert guest(from_ip("2001:db8:1:2::1")).status_code == 201
    assert error(guest(from_ip("2001:db8:1:2::2"))) == (429, "rate_limited")
    assert guest(from_ip("2001:db8:1:3::1")).status_code == 201


@needs_db
@pytest.mark.parametrize(("name", "url", "body"), [
    ("email_register", "/v1/auth/email/register", {"email": "x@example.com", "password": PASSWORD, "device": DEVICE}),
    ("email_login", "/v1/auth/email/login", {"email": "x@example.com", "password": PASSWORD, "device": DEVICE}),
    ("phone_otp", "/v1/auth/phone/otp", {"phone": "+998901234567"}),
    ("phone_verify", "/v1/auth/phone/verify", {"phone": "+998901234567", "code": "123456", "device": DEVICE}),
    ("oauth", "/v1/auth/oauth/google", {"id_token": "x.y.z", "device": DEVICE}),
])
def test_every_login_method_is_limited(api: TestClient, monkeypatch: pytest.MonkeyPatch, name: str, url: str,
                                       body: dict[str, Any]) -> None:
    small(monkeypatch, name, 1)
    c = from_ip("198.51.100.1")
    first = c.post(url, json=body)
    assert first.status_code != 429, first.text  # первый запрос проходит дальше лимита (какой бы ни был ответ)
    assert error(c.post(url, json=body)) == (429, "rate_limited")


@needs_db
def test_limit_counts_rejected_requests(api: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    small(monkeypatch, "oauth", 2)
    c = from_ip("198.51.100.2")
    for _ in range(2):
        assert c.post("/v1/auth/oauth/google", json={"id_token": "bad", "device": DEVICE}).status_code in (401, 503)
    assert error(c.post("/v1/auth/oauth/google", json={"id_token": "bad", "device": DEVICE})) == (429, "rate_limited")


# ---------- неверные пароли по e-mail ----------


def login(c: TestClient, email: str, password: str):  # noqa: ANN201
    return c.post("/v1/auth/email/login", json={"email": email, "password": password, "device": DEVICE})


@needs_db
def test_failed_logins_lock_the_email(api: TestClient, clock: Clock, monkeypatch: pytest.MonkeyPatch) -> None:
    small(monkeypatch, "email_login_failures", 3, minutes=15)
    api.post("/v1/auth/email/register", json={"email": "anya@example.com", "password": PASSWORD, "device": DEVICE})
    for ip in ("203.0.113.1", "203.0.113.2", "203.0.113.3"):  # с разных адресов — счётчик общий на e-mail
        assert error(login(from_ip(ip), "anya@example.com", "wrong-pass-1")) == (401, "invalid_credentials")
    r = login(api, "ANYA@example.com", PASSWORD)  # верный пароль уже не проверяется
    assert error(r) == (429, "too_many_failed_logins")
    assert r.json()["error"]["details"]["retry_after_s"] == 15 * 60
    assert error(login(api, "other@example.com", "wrong-pass-1")) == (401, "invalid_credentials")
    clock.shift(minutes=15)
    assert login(api, "anya@example.com", PASSWORD).status_code == 200


@needs_db
def test_successful_logins_do_not_count(api: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    small(monkeypatch, "email_login_failures", 2, minutes=15)
    api.post("/v1/auth/email/register", json={"email": "anya@example.com", "password": PASSWORD, "device": DEVICE})
    for _ in range(4):
        assert login(api, "anya@example.com", PASSWORD).status_code == 200


@needs_db
def test_unknown_email_is_locked_the_same_way(api: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    small(monkeypatch, "email_login_failures", 1, minutes=15)
    assert error(login(api, "nobody@example.com", "wrong-pass-1")) == (401, "invalid_credentials")
    assert error(login(api, "nobody@example.com", "wrong-pass-1")) == (429, "too_many_failed_logins")


# ---------- общий лимит SMS ----------


@pytest.fixture
def sms(api: TestClient, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    monkeypatch.setenv("CRYVEN_SMS_PROVIDER", "stub")
    STUB_OUTBOX.clear()
    yield api
    STUB_OUTBOX.clear()


@needs_db
def test_global_sms_limit(sms: TestClient, clock: Clock, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CRYVEN_SMS_HOURLY_LIMIT", "2")
    for i, ip in enumerate(("203.0.113.1", "203.0.113.2")):  # разные адреса и номера
        assert from_ip(ip).post("/v1/auth/phone/otp", json={"phone": f"+99890123456{i}"}).status_code == 202
    clock.shift(minutes=10)
    r = from_ip("203.0.113.3").post("/v1/auth/phone/otp", json={"phone": "+998901234569"})
    assert error(r) == (503, "sms_unavailable")
    assert r.headers["retry-after"] == str(50 * 60)
    assert len(STUB_OUTBOX) == 2
    clock.shift(minutes=50)
    assert from_ip("203.0.113.3").post("/v1/auth/phone/otp", json={"phone": "+998901234569"}).status_code == 202


@needs_db
def test_global_limit_is_not_spent_by_per_number_refusals(sms: TestClient, clock: Clock, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CRYVEN_SMS_HOURLY_LIMIT", "2")
    assert sms.post("/v1/auth/phone/otp", json={"phone": "+998901234560"}).status_code == 202
    for _ in range(5):  # отказы «рано» по номеру до общего лимита не доходят
        assert error(sms.post("/v1/auth/phone/otp", json={"phone": "+998901234560"})) == (429, "otp_too_soon")
    assert sms.post("/v1/auth/phone/otp", json={"phone": "+998901234561"}).status_code == 202


# ---------- хранение ----------


@needs_db
def test_counters_store_no_personal_data(api: TestClient, db: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    from_ip("203.0.113.77").post("/v1/auth/guest", json={"device": DEVICE})
    login(api, "secret.person@example.com", "wrong-pass-1")
    keys = db.scalars(select(RateLimit.key)).all()
    assert len(keys) == 3  # guest по IP, email_login по IP, неудача по e-mail
    assert all(re.fullmatch(r"[0-9a-f]{64}", k) for k in keys)


@needs_db
def test_stale_counters_are_cleaned(api: TestClient, db: Session, clock: Clock, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(limits, "CLEANUP_EVERY", 1)  # уборка при каждом учёте
    guest(from_ip("203.0.113.1"))
    clock.shift(days=1, seconds=1)
    guest(from_ip("203.0.113.2"))
    db.expire_all()
    assert len(db.scalars(select(RateLimit.key)).all()) == 1


def test_no_database_means_no_limits(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("CRYVEN_DATABASE_URL", raising=False)
    assert limits.hit("guest", "203.0.113.1") is None
    assert limits.blocked("email_login_failures", "a@example.com") is None
