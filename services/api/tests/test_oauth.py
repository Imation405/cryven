"""Вход через Apple и Google (A1.13): проверка ID-токена (RS256, JWKS, iss, aud, сроки, nonce) и вход по нему.

Ключи провайдеров заменены тестовыми (tests/oauth_keys.json), загрузка JWKS — подменой oidc.fetch.
"""

import base64
import hashlib
import json
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app import oidc, security
from app.errors import ApiError

from .conftest import DEVICE, bearer, needs_db, new_guest

KEYS = json.loads((Path(__file__).parent / "oauth_keys.json").read_text(encoding="utf-8"))
GOOGLE_ID, APPLE_ID = "123-web.apps.googleusercontent.com", "uz.cryven.app"
RAW_NONCE = "r4nd0m-n0nce"
PREFIX = bytes.fromhex("3031300d060960864801650304020105000420")


def b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def rsa(name: str) -> tuple[int, int, int]:
    k = KEYS[name]
    return int(k["n"], 16), k["e"], int(k["d"], 16)


def jwk(name: str, kid: str) -> dict[str, str]:
    n, e, _ = rsa(name)
    return {"kty": "RSA", "kid": kid, "use": "sig", "alg": "RS256", "n": b64(n.to_bytes(256, "big")), "e": b64(e.to_bytes(3, "big"))}


def sign(header: dict[str, Any], claims: dict[str, Any], key: str = "a") -> str:
    n, _, d = rsa(key)
    head, body = b64(json.dumps(header).encode()), b64(json.dumps(claims).encode())
    t = PREFIX + hashlib.sha256(f"{head}.{body}".encode()).digest()
    em = b"\x00\x01" + b"\xff" * (256 - len(t) - 3) + b"\x00" + t
    return f"{head}.{body}.{b64(pow(int.from_bytes(em, 'big'), d, n).to_bytes(256, 'big'))}"


def claims(provider: str, **over: Any) -> dict[str, Any]:
    now = int(security.now().timestamp())
    base = {
        "google": {"iss": "https://accounts.google.com", "aud": GOOGLE_ID, "sub": "107691503500061507151", "exp": now + 3600,
                   "iat": now, "email": "anya@gmail.com", "email_verified": True, "name": "Аня Google"},
        "apple": {"iss": "https://appleid.apple.com", "aud": APPLE_ID, "sub": "001234.abcdef0123.1234", "exp": now + 600,
                  "iat": now, "nonce": hashlib.sha256(RAW_NONCE.encode()).hexdigest(), "email": "x@privaterelay.appleid.com"},
    }[provider]
    return {k: v for k, v in {**base, **over}.items() if v is not None}


def token(provider: str = "google", key: str = "a", kid: str = "k1", header: dict[str, Any] | None = None, **over: Any) -> str:
    return sign(header or {"alg": "RS256", "kid": kid, "typ": "JWT"}, claims(provider, **over), key)


class Jwks:
    """Подмена загрузки ключей: набор ключей, счётчик загрузок, своё монотонное время."""

    def __init__(self) -> None:
        self.keys = [jwk("a", "k1")]
        self.calls = 0
        self.fail = False
        self.cache_control: str | None = "public, max-age=3600"
        self.t = 1000.0

    def fetch(self, url: str) -> tuple[bytes, str | None]:
        assert url in {p.jwks_url for p in oidc.PROVIDERS.values()}
        self.calls += 1
        if self.fail:
            raise OSError("сеть недоступна")
        return json.dumps({"keys": self.keys}).encode(), self.cache_control


@pytest.fixture
def jwks(monkeypatch: pytest.MonkeyPatch) -> Iterator[Jwks]:
    j = Jwks()
    monkeypatch.setattr(oidc, "fetch", j.fetch)
    monkeypatch.setattr(oidc, "_clock", lambda: j.t)
    monkeypatch.setenv("CRYVEN_GOOGLE_CLIENT_IDS", f"{GOOGLE_ID}, 123-android.apps.googleusercontent.com")
    monkeypatch.setenv("CRYVEN_APPLE_CLIENT_IDS", APPLE_ID)
    oidc.clear_cache()
    yield j
    oidc.clear_cache()


def reason(fn: Callable[[], Any]) -> tuple[int, str, str]:
    with pytest.raises(ApiError) as e:
        fn()
    return e.value.status, e.value.code, e.value.message


# ---------- RS256 ----------


def test_rs256_matches_openssl() -> None:
    n, e, _ = rsa("a")
    msg, sig = KEYS["vector"]["message"].encode(), bytes.fromhex(KEYS["vector"]["signature"])
    assert oidc.rs256_verify(n, e, msg, sig)
    assert not oidc.rs256_verify(n, e, msg + b"!", sig)
    assert not oidc.rs256_verify(n, e, msg, sig[:-1] + bytes([sig[-1] ^ 1]))
    nb, eb, _ = rsa("b")
    assert not oidc.rs256_verify(nb, eb, msg, sig)


def test_rs256_rejects_weak_keys() -> None:
    n, e, _ = rsa("a")
    sig = bytes.fromhex(KEYS["vector"]["signature"])
    msg = KEYS["vector"]["message"].encode()
    assert not oidc.rs256_verify(n, 1, msg, sig)  # e = 1: подпись = сообщение, подделать может любой
    short = n >> 1024
    assert not oidc.rs256_verify(short, e, msg, sig[: (short.bit_length() + 7) // 8])  # ключ короче 2048 бит
    assert not oidc.rs256_verify(n, e, msg, b"\x00" + sig)  # длина подписи не равна длине ключа
    assert not oidc.rs256_verify(n, e, msg, (n + 1).to_bytes(256, "big"))  # s ≥ n


# ---------- проверка токена ----------


def test_valid_tokens(jwks: Jwks) -> None:
    assert oidc.verify("google", token(), None)["sub"] == "107691503500061507151"
    assert oidc.verify("apple", token("apple"), RAW_NONCE)["sub"] == "001234.abcdef0123.1234"
    assert jwks.calls == 2  # у каждого провайдера свои ключи, дальше — из кеша
    oidc.verify("google", token(), None)
    assert jwks.calls == 2


def test_second_client_id_and_azp(jwks: Jwks) -> None:
    android = "123-android.apps.googleusercontent.com"
    assert oidc.verify("google", token(aud=android), None)
    assert oidc.verify("google", token(aud=[GOOGLE_ID, "other"], azp=android), None)


ROTTEN: list[tuple[str, Callable[[], str], str | None, str]] = [
    ("истёк", lambda: token(exp=int(security.now().timestamp()) - 61), None, "истёк"),
    ("из будущего", lambda: token(iat=int(security.now().timestamp()) + 120), None, "ещё не действует"),
    ("nbf", lambda: token(nbf=int(security.now().timestamp()) + 120), None, "ещё не действует"),
    ("exp строкой", lambda: token(exp="never"), None, "exp не число"),
    ("без exp", lambda: token(exp=None), None, "истёк"),
    ("чужой aud", lambda: token(aud="someone-else"), None, "aud"),
    ("несколько aud без azp", lambda: token(aud=[GOOGLE_ID, "other"]), None, "azp"),
    ("чужой iss", lambda: token(iss="https://evil.example"), None, "iss"),
    ("без sub", lambda: token(sub=""), None, "sub"),
    ("alg none", lambda: token(header={"alg": "none", "kid": "k1"}), None, "RS256"),
    ("alg HS256", lambda: token(header={"alg": "HS256", "kid": "k1"}), None, "RS256"),
    ("crit", lambda: token(header={"alg": "RS256", "kid": "k1", "crit": ["exp"]}), None, "crit"),
    ("без kid", lambda: token(header={"alg": "RS256"}), None, "kid"),
    ("чужой ключ", lambda: token(key="b"), None, "подпись"),
    ("подменённые claims", lambda: ".".join([token().split(".")[0], token(sub="victim").split(".")[1], token().split(".")[2]]),
     None, "подпись"),
    ("не JWT", lambda: "abc.def", None, "не JWT"),
    ("мусор в base64", lambda: "a*b.c.d", None, "не JWT"),
    ("nonce не тот", lambda: token(nonce=hashlib.sha256(b"other").hexdigest()), RAW_NONCE, "nonce не совпадает"),
    ("nonce в токене — не хеш", lambda: token(nonce=RAW_NONCE), RAW_NONCE, "nonce не совпадает"),
    ("nonce только в токене", lambda: token(nonce=hashlib.sha256(RAW_NONCE.encode()).hexdigest()), None, "nonce есть только"),
    ("nonce только в запросе", lambda: token(), RAW_NONCE, "nonce есть только"),
    # мусор в claims — 401, а не 500
    ("iss списком", lambda: token(iss=["https://accounts.google.com"]), None, "iss"),
    ("azp списком", lambda: token(aud=[GOOGLE_ID, "other"], azp=[GOOGLE_ID]), None, "azp"),
    ("nonce не ASCII", lambda: token(nonce="нонс"), RAW_NONCE, "nonce не совпадает"),
    ("заголовок — глубокий массив", lambda: f"{b64(b'[' * 3000 + b']' * 3000)}.{b64(b'{}')}.AA", None, "не JWT"),
]


@pytest.mark.parametrize(("name", "make", "nonce", "why"), ROTTEN, ids=[r[0] for r in ROTTEN])
def test_rejected_tokens(jwks: Jwks, name: str, make: Callable[[], str], nonce: str | None, why: str) -> None:
    status, code, message = reason(lambda: oidc.verify("google", make(), nonce))
    assert (status, code) == (401, "invalid_id_token")
    assert why in message, message


def test_google_token_is_not_an_apple_token(jwks: Jwks) -> None:
    assert "iss" in reason(lambda: oidc.verify("apple", token(aud=APPLE_ID), None))[2]


def test_not_configured(jwks: Jwks, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("CRYVEN_APPLE_CLIENT_IDS")
    assert reason(lambda: oidc.verify("apple", token("apple"), RAW_NONCE))[:2] == (503, "oauth_unavailable")
    assert jwks.calls == 0


def test_jwks_unavailable(jwks: Jwks) -> None:
    jwks.fail = True
    assert reason(lambda: oidc.verify("google", token(), None))[:2] == (503, "oauth_unavailable")


def test_stale_keys_used_when_provider_is_down(jwks: Jwks) -> None:
    oidc.verify("google", token(), None)
    jwks.t += 3601
    jwks.fail = True
    assert oidc.verify("google", token(), None)  # ключи устарели, загрузить новые не вышло — работаем по старым
    assert jwks.calls == 2


def test_cache_follows_max_age(jwks: Jwks) -> None:
    jwks.cache_control = "max-age=120"
    oidc.verify("google", token(), None)
    jwks.t += 119
    oidc.verify("google", token(), None)
    assert jwks.calls == 1
    jwks.t += 2
    oidc.verify("google", token(), None)
    assert jwks.calls == 2


def test_key_rotation(jwks: Jwks) -> None:
    oidc.verify("google", token(), None)
    jwks.keys = [jwk("b", "k2")]
    jwks.t += oidc.REFETCH_AFTER
    assert oidc.verify("google", token(key="b", kid="k2"), None)  # незнакомый kid — ключи загружены заново


def test_unknown_kid_does_not_hammer_provider(jwks: Jwks) -> None:
    oidc.verify("google", token(), None)
    for _ in range(5):
        assert "kid" in reason(lambda: oidc.verify("google", token(kid="nope"), None))[2]
    assert jwks.calls == 1  # загрузка была минуту назад — повторной нет


def test_empty_jwks_keeps_old_keys(jwks: Jwks) -> None:
    oidc.verify("google", token(), None)
    jwks.keys = [{"kty": "EC", "kid": "e1"}]
    jwks.t += 3601
    assert oidc.verify("google", token(), None)


# ---------- вход ----------


def login(c: TestClient, provider: str, tok: str, headers: dict[str, str] | None = None, **body: Any):  # noqa: ANN201
    return c.post(f"/v1/auth/oauth/{provider}", json={"id_token": tok, "device": DEVICE, **body}, headers=headers or {})


@pytest.fixture
def oauth(api: TestClient, jwks: Jwks) -> TestClient:
    return api


@needs_db
def test_google_first_and_second_login(oauth: TestClient) -> None:
    r = login(oauth, "google", token())
    assert r.status_code == 200, r.text
    body = r.json()
    assert (body["created"], body["merged_guest"], body["user"]["identities"]) == (True, False, ["google"])
    assert (body["user"]["display_name"], body["user"]["email"], body["user"]["is_guest"]) == ("Аня Google", None, False)
    again = login(oauth, "google", token()).json()
    assert (again["created"], again["user"]["id"]) == (False, body["user"]["id"])


@needs_db
def test_apple_login_with_nonce_and_name(oauth: TestClient) -> None:
    r = login(oauth, "apple", token("apple"), nonce=RAW_NONCE, display_name="Аня")
    assert r.status_code == 200, r.text
    assert (r.json()["user"]["display_name"], r.json()["user"]["identities"]) == ("Аня", ["apple"])
    r = login(oauth, "apple", token("apple"))  # nonce в токене есть, а исходной строки нет
    assert (r.status_code, r.json()["error"]["code"], r.headers["www-authenticate"]) == (401, "invalid_id_token", "Bearer")


@needs_db
def test_same_email_is_a_separate_account(oauth: TestClient) -> None:
    owner = oauth.post("/v1/auth/email/register", json={"email": "anya@gmail.com", "password": "secret-pass-1", "device": DEVICE}).json()
    g = login(oauth, "google", token()).json()  # тот же адрес в токене: аккаунты по e-mail не связываются
    assert (g["created"], g["user"]["id"] != owner["user"]["id"], g["user"]["email"]) == (True, True, None)


@needs_db
def test_guest_upgrades_by_apple(oauth: TestClient) -> None:
    gt = new_guest(oauth)
    guest_id = oauth.get("/v1/me", headers=bearer(gt)).json()["id"]
    body = login(oauth, "apple", token("apple"), headers=bearer(gt), nonce=RAW_NONCE).json()
    assert (body["user"]["id"], body["created"], body["merged_guest"], body["user"]["is_guest"]) == (guest_id, False, False, False)
    assert oauth.get("/v1/me", headers=bearer(gt)).status_code == 401


@needs_db
def test_guest_merges_into_google_account(oauth: TestClient) -> None:
    owner = login(oauth, "google", token()).json()
    gt = new_guest(oauth)
    oauth.put("/v1/me/goals", json={"goal": "ccna", "daily_minutes": 15}, headers=bearer(gt))
    r = login(oauth, "google", token(), headers=bearer(gt))
    assert (r.json()["merged_guest"], r.json()["user"]["id"]) == (True, owner["user"]["id"])
    assert oauth.get("/v1/me/goals", headers=bearer(r.json()["tokens"])).json()["goal"] == "ccna"


@needs_db
def test_one_person_two_providers_two_accounts(oauth: TestClient) -> None:
    a = login(oauth, "google", token()).json()["user"]["id"]
    b = login(oauth, "apple", token("apple", sub="107691503500061507151"), nonce=RAW_NONCE).json()["user"]["id"]
    assert a != b  # один и тот же sub у разных провайдеров — разные люди


@needs_db
def test_rejections_through_api(oauth: TestClient) -> None:
    assert login(oauth, "google", token(key="b")).json()["error"]["code"] == "invalid_id_token"
    assert login(oauth, "facebook", token()).status_code == 422
    r = login(oauth, "google", token(), headers={"Authorization": "Bearer cva_nope"})
    assert (r.status_code, r.json()["error"]["code"]) == (401, "unauthorized")


@needs_db
def test_deleted_account_signs_up_again(oauth: TestClient) -> None:
    first = login(oauth, "google", token()).json()
    assert oauth.delete("/v1/me", headers=bearer(first["tokens"])).status_code == 204
    again = login(oauth, "google", token()).json()
    assert (again["created"], again["user"]["id"] != first["user"]["id"]) == (True, True)
