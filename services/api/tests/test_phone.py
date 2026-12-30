"""Вход по телефону (A1.12): SMS-код через заглушку, лимиты отправок и попыток, привязка к гостю."""

import re
from collections.abc import Iterator
from datetime import timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import phone_otp, security
from app.main import app
from app.models import PhoneOtp, UserAccount
from app.sms import STUB_OUTBOX, SmsError, get_sms

from .conftest import DEVICE, bearer, needs_db, new_guest

pytestmark = needs_db
PHONE = "+998901234567"


@pytest.fixture
def sms(api: TestClient, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    monkeypatch.setenv("CRYVEN_SMS_PROVIDER", "stub")
    STUB_OUTBOX.clear()
    yield api
    STUB_OUTBOX.clear()


class Clock:
    def __init__(self, monkeypatch: pytest.MonkeyPatch) -> None:
        self.t = security.now()
        monkeypatch.setattr(security, "now", lambda: self.t)

    def shift(self, **kw: float) -> None:
        self.t += timedelta(**kw)


@pytest.fixture
def clock(monkeypatch: pytest.MonkeyPatch) -> Clock:
    return Clock(monkeypatch)


def request_code(c: TestClient, phone: str = PHONE) -> str:
    r = c.post("/v1/auth/phone/otp", json={"phone": phone})
    assert r.status_code == 202, r.text
    msg = STUB_OUTBOX[-1]
    assert msg.phone == phone
    m = re.search(r"\b(\d{6})\b", msg.text)
    assert m, msg.text
    return m.group(1)


def verify(c: TestClient, code: str, phone: str = PHONE, headers: dict[str, str] | None = None):  # noqa: ANN201
    return c.post("/v1/auth/phone/verify", json={"phone": phone, "code": code, "device": DEVICE}, headers=headers or {})


def error(r: Any) -> tuple[int, str]:
    return r.status_code, r.json()["error"]["code"]


def test_otp_and_first_login_creates_account(sms: TestClient) -> None:
    r = sms.post("/v1/auth/phone/otp", json={"phone": PHONE})
    assert (r.status_code, r.json()) == (202, {"expires_in_s": 300, "retry_after_s": 60})
    code = re.search(r"\d{6}", STUB_OUTBOX[-1].text).group(0)  # type: ignore[union-attr]
    r = verify(sms, code)
    assert r.status_code == 200, r.text
    body = r.json()
    assert (body["created"], body["merged_guest"]) == (True, False)
    assert (body["user"]["phone"], body["user"]["identities"], body["user"]["is_guest"]) == (PHONE, ["phone"], False)
    assert sms.get("/v1/me", headers=bearer(body["tokens"])).json()["id"] == body["user"]["id"]


def test_second_login_finds_account(sms: TestClient, clock: Clock) -> None:
    first = verify(sms, request_code(sms)).json()
    clock.shift(seconds=61)
    again = verify(sms, request_code(sms))
    assert (again.status_code, again.json()["created"], again.json()["user"]["id"]) == (200, False, first["user"]["id"])


def test_code_is_single_use(sms: TestClient) -> None:
    code = request_code(sms)
    assert verify(sms, code).status_code == 200
    assert error(verify(sms, code)) == (401, "code_expired")


def test_code_expires(sms: TestClient, clock: Clock) -> None:
    code = request_code(sms)
    clock.shift(minutes=5)
    assert error(verify(sms, code)) == (401, "code_expired")


def test_verify_without_request(sms: TestClient) -> None:
    r = verify(sms, "123456")
    assert error(r) == (401, "code_expired")
    assert r.headers["www-authenticate"] == "Bearer"


def test_resend_too_soon(sms: TestClient, clock: Clock) -> None:
    old = request_code(sms)
    clock.shift(seconds=45)
    r = sms.post("/v1/auth/phone/otp", json={"phone": PHONE})
    assert error(r) == (429, "otp_too_soon")
    assert (r.json()["error"]["details"], r.headers["retry-after"]) == ({"retry_after_s": 15}, "15")
    assert len(STUB_OUTBOX) == 1
    clock.shift(seconds=15)
    new = request_code(sms)
    if new != old:  # новый код отменяет прежний (совпасть они могут с вероятностью 1e-6)
        assert error(verify(sms, old))[1] == "invalid_code"
    assert verify(sms, new).status_code == 200


def test_other_number_is_not_limited(sms: TestClient) -> None:
    request_code(sms)
    request_code(sms, "+998907654321")


def test_send_limit_per_window(sms: TestClient, clock: Clock) -> None:
    start = clock.t
    for i in range(phone_otp.MAX_SENDS):
        r = sms.post("/v1/auth/phone/otp", json={"phone": PHONE})
        assert r.status_code == 202, (i, r.text)
        clock.shift(seconds=61)
    # последний разрешённый ответ уже сообщает, что следующий код — только после окна
    assert r.json()["retry_after_s"] == 3600 - 61 * (phone_otp.MAX_SENDS - 1)
    r = sms.post("/v1/auth/phone/otp", json={"phone": PHONE})
    assert error(r) == (429, "otp_send_limit")
    left = start + phone_otp.SEND_WINDOW - clock.t
    assert r.json()["error"]["details"]["retry_after_s"] == int(left.total_seconds())
    clock.t = start + phone_otp.SEND_WINDOW
    assert sms.post("/v1/auth/phone/otp", json={"phone": PHONE}).status_code == 202
    assert len(STUB_OUTBOX) == phone_otp.MAX_SENDS + 1


def test_verify_does_not_reset_send_limit(sms: TestClient, clock: Clock) -> None:
    for _ in range(phone_otp.MAX_SENDS):
        assert verify(sms, request_code(sms)).status_code == 200
        clock.shift(seconds=61)
    assert error(sms.post("/v1/auth/phone/otp", json={"phone": PHONE})) == (429, "otp_send_limit")


def test_wrong_code_attempts(sms: TestClient, clock: Clock) -> None:
    code = request_code(sms)
    wrong = "000000" if code != "000000" else "111111"
    for left in range(phone_otp.MAX_ATTEMPTS - 1, 0, -1):
        r = verify(sms, wrong)
        assert error(r) == (401, "invalid_code")
        assert r.json()["error"]["details"] == {"attempts_left": left}
    clock.shift(seconds=10)
    r = verify(sms, wrong)
    assert error(r) == (429, "too_many_attempts")
    assert r.json()["error"]["details"] == {"retry_after_s": 50}  # новый код — через минуту после прошлого
    assert error(verify(sms, code)) == (401, "code_expired")  # код погашен, верный тоже не подходит
    clock.shift(seconds=50)
    assert verify(sms, request_code(sms)).status_code == 200  # новый код — новые попытки


def test_code_stored_hashed(sms: TestClient, db: Session) -> None:
    code = request_code(sms)
    row = db.get_one(PhoneOtp, PHONE)
    assert row.code_hash is not None and code not in row.code_hash and len(row.code_hash) == 64


def test_sms_not_configured(api: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("CRYVEN_SMS_PROVIDER", raising=False)
    assert error(api.post("/v1/auth/phone/otp", json={"phone": PHONE})) == (503, "sms_unavailable")
    monkeypatch.setenv("CRYVEN_SMS_PROVIDER", "nope")
    assert error(api.post("/v1/auth/phone/otp", json={"phone": PHONE})) == (503, "sms_unavailable")


def test_provider_failure_spends_nothing(sms: TestClient, db: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    class Broken:
        def send(self, phone: str, text: str) -> None:
            raise SmsError("нет баланса")

    monkeypatch.setitem(app.dependency_overrides, get_sms, lambda: Broken())
    assert error(sms.post("/v1/auth/phone/otp", json={"phone": PHONE})) == (503, "sms_unavailable")
    assert db.get(PhoneOtp, PHONE) is None  # ни кода, ни отправки в счётчике
    del app.dependency_overrides[get_sms]
    request_code(sms)  # и пауза между отправками не началась


def test_guest_upgrades_by_phone(sms: TestClient) -> None:
    g = new_guest(sms)
    guest_id = sms.get("/v1/me", headers=bearer(g)).json()["id"]
    body = verify(sms, request_code(sms), headers=bearer(g)).json()
    assert (body["user"]["id"], body["user"]["is_guest"], body["created"], body["merged_guest"]) == (guest_id, False, False, False)
    assert body["user"]["identities"] == ["phone"]
    assert sms.get("/v1/me", headers=bearer(g)).status_code == 401  # сессия гостя закрыта


def test_guest_merges_into_phone_account(sms: TestClient, db: Session, clock: Clock) -> None:
    owner = verify(sms, request_code(sms)).json()
    g = new_guest(sms)
    guest_id = sms.get("/v1/me", headers=bearer(g)).json()["id"]
    sms.put("/v1/me/goals", json={"goal": "ccna", "daily_minutes": 15}, headers=bearer(g))
    clock.shift(seconds=61)
    r = verify(sms, request_code(sms), headers=bearer(g))
    assert (r.status_code, r.json()["merged_guest"], r.json()["user"]["id"]) == (200, True, owner["user"]["id"])
    assert sms.get("/v1/me/goals", headers=bearer(r.json()["tokens"])).json()["goal"] == "ccna"
    assert db.get_one(UserAccount, guest_id).deleted_at is not None


def test_invalid_token_does_not_spend_code(sms: TestClient) -> None:
    code = request_code(sms)
    assert error(verify(sms, code, headers={"Authorization": "Bearer cva_nope"})) == (401, "unauthorized")
    assert verify(sms, code).status_code == 200


def test_delete_account_forgets_phone(sms: TestClient, db: Session, clock: Clock) -> None:
    body = verify(sms, request_code(sms)).json()
    assert sms.delete("/v1/me", headers=bearer(body["tokens"])).status_code == 204
    assert db.scalar(select(PhoneOtp.phone).where(PhoneOtp.phone == PHONE)) is None
    db.expire_all()
    assert db.get_one(UserAccount, body["user"]["id"]).phone is None
    again = verify(sms, request_code(sms)).json()  # номер свободен: новый аккаунт
    assert (again["created"], again["user"]["id"] != body["user"]["id"]) == (True, True)


def test_stale_rows_are_cleaned(sms: TestClient, db: Session, clock: Clock) -> None:
    request_code(sms)
    clock.shift(hours=1, seconds=1)
    request_code(sms, "+998907654321")
    db.expire_all()
    assert db.scalars(select(PhoneOtp.phone)).all() == ["+998907654321"]
