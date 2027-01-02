"""Проверка ID-токенов Apple и Google (A1.13) — только стандартная библиотека, как пароли и токены в security.py.

ID-токен — JWT с подписью RS256. Проверяется всё, на что опирается вход:
- заголовок: `alg` строго RS256 (никаких `none`/HS256), ключ по `kid` — только из JWKS провайдера по зашитому адресу
  (`jku`/`x5u` из токена не используются);
- подпись: RSASSA-PKCS1-v1_5 с SHA-256 по RFC 8017, п. 8.2.2 — ожидаемый блок строится целиком и сравнивается
  с результатом побайтно (без разбора ASN.1: на разборе ломаются подделки подписи); ключ — не короче 2048 бит;
- `iss` провайдера, `aud` — один из наших client id (CRYVEN_GOOGLE_CLIENT_IDS / CRYVEN_APPLE_CLIENT_IDS),
  `exp`/`iat`/`nbf` с допуском CLOCK_SKEW, непустой `sub`;
- `nonce`: если он есть в токене или в запросе, в токене должен быть SHA-256 (hex) от присланного в запросе
  (провайдеру клиент передаёт хеш, нам — исходную строку: перехваченный токен без неё бесполезен).

JWKS кешируется (Cache-Control max-age, по умолчанию час); незнакомый `kid` (провайдер сменил ключи) — повторная
загрузка не чаще раза в REFETCH_AFTER, чтобы мусорные токены не превращались в запросы к провайдеру.
"""

import base64
import binascii
import hashlib
import hmac
import json
import re
import threading
import time
import urllib.request
from dataclasses import dataclass, field
from datetime import timedelta
from typing import Any, Literal

from . import security
from .config import get_settings
from .errors import ApiError

Provider = Literal["apple", "google"]


@dataclass(frozen=True)
class ProviderInfo:
    issuers: frozenset[str]
    jwks_url: str
    audience_env: str  # переменная окружения с нашими client id (config.py)


PROVIDERS: dict[str, ProviderInfo] = {
    "apple": ProviderInfo(frozenset({"https://appleid.apple.com"}), "https://appleid.apple.com/auth/keys", "CRYVEN_APPLE_CLIENT_IDS"),
    "google": ProviderInfo(frozenset({"https://accounts.google.com", "accounts.google.com"}),
                           "https://www.googleapis.com/oauth2/v3/certs", "CRYVEN_GOOGLE_CLIENT_IDS"),
}

CLOCK_SKEW = timedelta(minutes=1)
MIN_KEY_BYTES = 256  # RSA-2048
JWKS_TTL_DEFAULT, JWKS_TTL_MAX = 3600.0, 86400.0
REFETCH_AFTER = 60.0  # с — повторная загрузка JWKS при незнакомом kid
FETCH_TIMEOUT, FETCH_MAX_BYTES = 5.0, 1 << 20
MAX_TOKEN_CHARS = 8192

# DigestInfo для SHA-256 (RFC 8017, п. 9.2, примечание 1)
_SHA256_PREFIX = bytes.fromhex("3031300d060960864801650304020105000420")


def invalid(reason: str) -> ApiError:
    return ApiError(401, "invalid_id_token", f"ID-токен не прошёл проверку: {reason}", headers={"WWW-Authenticate": "Bearer"})


def unavailable(message: str) -> ApiError:
    return ApiError(503, "oauth_unavailable", message)


# ---------- RS256 ----------


def rs256_verify(n: int, e: int, signing_input: bytes, signature: bytes) -> bool:
    k = (n.bit_length() + 7) // 8
    if k < MIN_KEY_BYTES or e < 3 or e % 2 == 0 or len(signature) != k:
        return False
    s = int.from_bytes(signature, "big")
    if s >= n:
        return False
    em = pow(s, e, n).to_bytes(k, "big")
    t = _SHA256_PREFIX + hashlib.sha256(signing_input).digest()
    expected = b"\x00\x01" + b"\xff" * (k - len(t) - 3) + b"\x00" + t
    return hmac.compare_digest(em, expected)


_B64URL = re.compile(r"^[A-Za-z0-9_-]*$")


def b64url(s: str) -> bytes:
    if not _B64URL.match(s):
        raise ValueError("не base64url")
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


# ---------- JWKS ----------


@dataclass
class _Keys:
    keys: dict[str, tuple[int, int]] = field(default_factory=dict)  # kid → (n, e)
    expires: float = 0.0  # time.monotonic()
    fetched: float = float("-inf")


def fetch(url: str) -> tuple[bytes, str | None]:
    """Загрузка JWKS: (тело, Cache-Control). Тесты подменяют эту функцию."""
    req = urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": "cryven-api"})
    with urllib.request.urlopen(req, timeout=FETCH_TIMEOUT) as r:  # noqa: S310 — адреса зашиты в PROVIDERS, только https
        return r.read(FETCH_MAX_BYTES), r.headers.get("Cache-Control")


def _parse_jwks(body: bytes) -> dict[str, tuple[int, int]]:
    keys: dict[str, tuple[int, int]] = {}
    data = json.loads(body)
    for k in data.get("keys", []) if isinstance(data, dict) else []:
        if not isinstance(k, dict) or k.get("kty") != "RSA" or k.get("use", "sig") != "sig" or k.get("alg", "RS256") != "RS256":
            continue
        try:
            keys[str(k["kid"])] = (int.from_bytes(b64url(k["n"]), "big"), int.from_bytes(b64url(k["e"]), "big"))
        except (KeyError, TypeError, ValueError):
            continue
    return keys


def _max_age(cache_control: str | None) -> float:
    m = re.search(r"max-age=(\d+)", cache_control or "")
    return min(float(m.group(1)), JWKS_TTL_MAX) if m else JWKS_TTL_DEFAULT


_cache: dict[str, _Keys] = {p.jwks_url: _Keys() for p in PROVIDERS.values()}
# Своя блокировка у каждого провайдера: загрузку ключей ждут только его токены, и загрузка идёт одна.
_locks = {url: threading.Lock() for url in _cache}
_clock = time.monotonic  # тесты подменяют


def clear_cache() -> None:
    for url, lock in _locks.items():
        with lock:
            _cache[url] = _Keys()


def _key(url: str, kid: str) -> tuple[int, int] | None:
    """Ключ по kid. Ошибка загрузки при пустом кеше — 503; при старом кеше работаем по нему."""
    with _locks[url]:
        c = _cache[url]
        now = _clock()
        stale = now >= c.expires
        if (stale or kid not in c.keys) and now - c.fetched >= REFETCH_AFTER:
            c.fetched = now
            try:
                body, cc = fetch(url)
                keys = _parse_jwks(body)
                if not keys:
                    raise ValueError("в JWKS нет ключей RS256")  # пустой ответ не затирает рабочие ключи
                c.keys, c.expires = keys, now + _max_age(cc)
            except (OSError, ValueError) as e:  # сеть, HTTP, битый JSON
                if not c.keys:
                    raise unavailable(f"Не удалось загрузить ключи провайдера: {type(e).__name__}") from None
        return c.keys.get(kid)


# ---------- проверка токена ----------


def audiences(provider: str) -> frozenset[str]:
    s = get_settings()
    return s.apple_client_ids if provider == "apple" else s.google_client_ids


def verify(provider: str, token: str, nonce: str | None) -> dict[str, Any]:
    """Claims проверенного токена; иначе 401 `invalid_id_token` (причина — в message) или 503 `oauth_unavailable`."""
    info = PROVIDERS[provider]
    aud_ok = audiences(provider)
    if not aud_ok:
        raise unavailable(f"Вход через {provider} не настроен ({info.audience_env})")
    parts = token.split(".")
    if len(token) > MAX_TOKEN_CHARS or len(parts) != 3:
        raise invalid("не JWT")
    try:
        header, claims = json.loads(b64url(parts[0])), json.loads(b64url(parts[1]))
        signature = b64url(parts[2])
    except (ValueError, binascii.Error, UnicodeDecodeError, RecursionError):  # RecursionError — защита на других версиях Python
        raise invalid("не JWT") from None
    if not isinstance(header, dict) or not isinstance(claims, dict):
        raise invalid("не JWT")
    if header.get("alg") != "RS256":
        raise invalid("алгоритм подписи не RS256")
    if "crit" in header:  # RFC 7515, п. 4.1.11: расширений мы не понимаем
        raise invalid("неподдерживаемый заголовок crit")
    kid = header.get("kid")
    key = _key(info.jwks_url, kid) if isinstance(kid, str) else None
    if key is None:
        raise invalid("неизвестный ключ подписи (kid)")
    if not rs256_verify(*key, f"{parts[0]}.{parts[1]}".encode(), signature):
        raise invalid("подпись неверна")
    _check_claims(claims, info, aud_ok, nonce)
    return claims


def _num(claims: dict[str, Any], name: str) -> float | None:
    v = claims.get(name)
    if v is None:
        return None
    if isinstance(v, bool) or not isinstance(v, int | float):
        raise invalid(f"{name} не число")
    return float(v)


def _check_claims(claims: dict[str, Any], info: ProviderInfo, aud_ok: frozenset[str], nonce: str | None) -> None:
    iss = claims.get("iss")
    if not isinstance(iss, str) or iss not in info.issuers:
        raise invalid("чужой издатель (iss)")
    aud = claims.get("aud")
    auds = [aud] if isinstance(aud, str) else aud if isinstance(aud, list) else []
    if not any(isinstance(a, str) and a in aud_ok for a in auds):
        raise invalid("токен выдан не нашему приложению (aud)")
    azp = claims.get("azp")
    if len(auds) > 1 and not (isinstance(azp, str) and azp in aud_ok):  # OIDC Core 3.1.3.7: несколько aud — нужен наш azp
        raise invalid("токен выдан не нашему приложению (azp)")
    now = security.now().timestamp()
    skew = CLOCK_SKEW.total_seconds()
    exp, iat, nbf = _num(claims, "exp"), _num(claims, "iat"), _num(claims, "nbf")
    if exp is None or exp <= now - skew:
        raise invalid("истёк (exp)")
    if (iat is not None and iat > now + skew) or (nbf is not None and nbf > now + skew):
        raise invalid("ещё не действует (iat/nbf)")
    sub = claims.get("sub")
    if not isinstance(sub, str) or not sub or len(sub) > 255:
        raise invalid("нет sub")
    got = claims.get("nonce")
    if got is not None or nonce is not None:
        if not isinstance(got, str) or nonce is None:
            raise invalid("nonce есть только в токене или только в запросе")
        if not hmac.compare_digest(got.lower().encode(), hashlib.sha256(nonce.encode()).hexdigest().encode()):
            raise invalid("nonce не совпадает")
