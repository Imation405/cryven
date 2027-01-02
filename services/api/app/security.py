"""Пароли и токены — только стандартная библиотека (новые зависимости — по согласованию, AGENTS.md).

Пароль: scrypt с параметрами OWASP (N=2^14, r=8, p=5 — 16 МБ, ~0,4 с), формат `scrypt$N$r$p$соль$хеш`;
параметры хранятся в хеше, поэтому их можно усилить, не ломая старые пароли.

Токены непрозрачные: 32 случайных байта, в базе — только SHA-256. Access живёт 15 минут, refresh — 180 дней
и одноразовый (при обновлении выдаётся новый). Подписи и секрета на сервере нет: отзыв мгновенный,
цена — один запрос к базе на проверку токена.
"""

import base64
import hashlib
import hmac
import secrets
from datetime import UTC, datetime, timedelta

ACCESS_TTL = timedelta(minutes=15)
REFRESH_TTL = timedelta(days=180)
# Повтор старого refresh в течение этого окна — не кража, а потерянный ответ (мобильная сеть): выдаём новую пару.
REFRESH_GRACE = timedelta(minutes=2)

SCRYPT_N, SCRYPT_R, SCRYPT_P = 2**14, 8, 5
_MAXMEM = 64 * 1024 * 1024


def now() -> datetime:
    """Текущее время UTC. Тесты подменяют эту функцию, чтобы проверить сроки токенов."""
    return datetime.now(UTC)


def new_token(kind: str) -> str:
    """kind: "a" — access, "r" — refresh. Префикс помогает узнать токен в логах и сканерах секретов."""
    return f"cv{kind}_{secrets.token_urlsafe(32)}"


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _scrypt(password: str, salt: str, n: int, r: int, p: int) -> str:
    dk = hashlib.scrypt(password.encode(), salt=salt.encode(), n=n, r=r, p=p, maxmem=_MAXMEM, dklen=32)
    return base64.b64encode(dk).decode()


def hash_password(password: str) -> str:
    salt = secrets.token_urlsafe(16)
    return f"scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}${salt}${_scrypt(password, salt, SCRYPT_N, SCRYPT_R, SCRYPT_P)}"


def verify_password(password: str, encoded: str | None) -> bool:
    """Нет хеша (аккаунта нет или вход без пароля) — всё равно считаем scrypt, чтобы время ответа не выдавало e-mail."""
    if encoded is None:
        _scrypt(password, "-", SCRYPT_N, SCRYPT_R, SCRYPT_P)
        return False
    try:
        algo, n, r, p, salt, digest = encoded.split("$")
        if algo != "scrypt":
            return False
        return hmac.compare_digest(_scrypt(password, salt, int(n), int(r), int(p)), digest)
    except ValueError:
        return False


def needs_rehash(encoded: str) -> bool:
    return not encoded.startswith(f"scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}$")
