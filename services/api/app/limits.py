"""Лимиты запросов (A1.14): по IP на методы входа, по e-mail на неверные пароли, общий лимит SMS.

Счётчик — фиксированное окно в таблице rate_limits, одна строка на ключ. Ключ — SHA-256 от правила и субъекта,
поэтому ни IP, ни e-mail в базе нет (ТЗ 4: минимум персональных данных). Счётчик пишется отдельной короткой
транзакцией: запрос, который закончился ошибкой и откатом (неверный пароль — 401), всё равно засчитан.

IP клиента — request.client.host. За прокси его подставляет uvicorn из X-Forwarded-For, если адрес прокси есть
в --forwarded-allow-ips (по умолчанию 127.0.0.1 и ::1 — nginx на той же машине); подделать адрес заголовком
клиент не может: uvicorn берёт правый адрес, которому не доверяет. IPv6 считается по /64 — у абонента обычно
целая подсеть, и новый адрес из неё лимит не обходит.

Лимиты по IP щедрые: у мобильных операторов (CGNAT) и в учебных центрах за одним адресом много людей.
Жёсткие лимиты — на номер (phone_otp.py), на e-mail и общий на SMS: он и есть защита от накрутки SMS
с множества адресов.
"""

import hashlib
import ipaddress
import secrets
from collections.abc import Callable
from dataclasses import dataclass
from datetime import timedelta

from fastapi import Request
from sqlalchemy import Engine, case, delete, select
from sqlalchemy.dialects.postgresql import insert

from . import security
from .config import get_settings
from .db import engine_for
from .errors import too_many
from .models import RateLimit


@dataclass(frozen=True)
class Rule:
    limit: int
    window: timedelta


RULES: dict[str, Rule] = {
    # по IP (/64 для IPv6)
    "guest": Rule(60, timedelta(hours=1)),
    "email_register": Rule(30, timedelta(hours=1)),
    "email_login": Rule(60, timedelta(minutes=15)),
    "phone_otp": Rule(20, timedelta(hours=1)),
    "phone_verify": Rule(60, timedelta(minutes=15)),
    "oauth": Rule(60, timedelta(minutes=15)),
    # по e-mail: неверные пароли (и для несуществующего e-mail — так ответ не выдаёт, есть ли аккаунт)
    "email_login_failures": Rule(10, timedelta(minutes=15)),
}
SMS_WINDOW = timedelta(hours=1)  # общий лимит SMS на все номера — CRYVEN_SMS_HOURLY_LIMIT за это окно

CLEANUP_EVERY = 200  # примерно каждый 200-й учёт попутно удаляет старые счётчики
CLEANUP_AFTER = timedelta(days=1)  # больше самого длинного окна


def client_ip(request: Request) -> str:
    host = request.client.host if request.client else ""
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return host or "unknown"
    if isinstance(ip, ipaddress.IPv6Address):
        if ip.ipv4_mapped is not None:
            return str(ip.ipv4_mapped)
        return str(ipaddress.IPv6Network((ip, 64), strict=False))
    return str(ip)


def _key(name: str, subject: str) -> str:
    return hashlib.sha256(f"{name}:{subject}".encode()).hexdigest()


def _engine() -> Engine | None:
    url = get_settings().database_url
    return engine_for(url) if url else None


def hit(name: str, subject: str, rule: Rule | None = None) -> timedelta | None:
    """Засчитать запрос. Лимит превышен — сколько ждать до конца окна; иначе None.
    Без базы лимитов нет: такой запрос всё равно получит 503 от get_session."""
    rule = rule or RULES[name]
    engine = _engine()
    if engine is None:
        return None
    t = security.now()
    expired = RateLimit.window_start <= t - rule.window
    stmt = (
        insert(RateLimit).values(key=_key(name, subject), window_start=t, hits=1)
        .on_conflict_do_update(index_elements=[RateLimit.key], set_={
            "hits": case((expired, 1), else_=RateLimit.hits + 1),
            "window_start": case((expired, t), else_=RateLimit.window_start),
        })
        .returning(RateLimit.hits, RateLimit.window_start)
    )
    with engine.begin() as c:
        hits, start = c.execute(stmt).one()
        if secrets.randbelow(CLEANUP_EVERY) == 0:
            stale = select(RateLimit.key).where(RateLimit.window_start < t - CLEANUP_AFTER).limit(1000).with_for_update(skip_locked=True)
            c.execute(delete(RateLimit).where(RateLimit.key.in_(stale)))
    return start + rule.window - t if hits > rule.limit else None


def blocked(name: str, subject: str) -> timedelta | None:
    """Лимит уже исчерпан? Ничего не засчитывает — для счётчика неудач, который растёт только при неудаче."""
    rule = RULES[name]
    engine = _engine()
    if engine is None:
        return None
    t = security.now()
    with engine.connect() as c:
        row = c.execute(select(RateLimit.hits, RateLimit.window_start).where(RateLimit.key == _key(name, subject))).first()
    if row is None or row.window_start <= t - rule.window or row.hits < rule.limit:
        return None
    return row.window_start + rule.window - t


def per_ip(name: str) -> Callable[[Request], None]:
    """Зависимость маршрута: лимит `name` на адрес клиента. Правило читается при запросе — тесты его подменяют."""
    def limit_by_ip(request: Request) -> None:
        wait = hit(name, client_ip(request))
        if wait is not None:
            raise too_many("rate_limited", "Слишком много запросов с этого адреса — попробуйте позже", wait)
    return limit_by_ip
