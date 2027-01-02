"""Коды входа по SMS (A1.12): выдача с лимитами и проверка. Код хранится только хешем.

Лимиты на номер: новый код — не раньше чем через RESEND_AFTER после прошлого и не больше MAX_SENDS SMS за SEND_WINDOW;
код действует CODE_TTL и гасится после MAX_ATTEMPTS неверных вводов. Подбор: не больше 25 попыток в час из миллиона кодов.
Запросы к одному номеру идут по очереди (блокировка строки), поэтому параллельные запросы лимиты не обходят.

Лимит запросов кода по IP и общий лимит SMS на все номера — limits.py (A1.14), защита от накрутки SMS.
"""

import hashlib
import hmac
import secrets
from datetime import datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from . import limits, security
from .config import get_settings
from .errors import ApiError, seconds, too_many
from .models import PhoneOtp
from .sms import SmsError, SmsSender, unavailable

CODE_DIGITS = 6
CODE_TTL = timedelta(minutes=5)
RESEND_AFTER = timedelta(seconds=60)
SEND_WINDOW, MAX_SENDS = timedelta(hours=1), 5
MAX_ATTEMPTS = 5
SMS_TEXT = "Код входа в Cryven: {code}. Никому его не сообщайте."


def _hash(phone: str, code: str) -> str:
    return hashlib.sha256(f"{phone}:{code}".encode()).hexdigest()


def _next_send_in(row: PhoneOtp, t: datetime) -> timedelta:
    """Через сколько можно запросить новый код (0 — уже можно)."""
    waits = [timedelta(0)]
    if row.sent_at is not None:
        waits.append(row.sent_at + RESEND_AFTER - t)
    window_end = row.window_started_at + SEND_WINDOW
    if row.sends >= MAX_SENDS and t < window_end:
        waits.append(window_end - t)
    return max(waits)


def send_code(db: Session, phone: str, sms: SmsSender) -> tuple[int, int]:
    """Новый код на номер, прежний перестаёт действовать. Возвращает (expires_in_s, retry_after_s); коммитит сам."""
    t = security.now()
    # Уборка: окно лимита прошло, код давно истёк. Чужие заблокированные строки пропускаются — ждать их незачем.
    stale = select(PhoneOtp.phone).where(PhoneOtp.sent_at < t - SEND_WINDOW).limit(100).with_for_update(skip_locked=True)
    db.execute(delete(PhoneOtp).where(PhoneOtp.phone.in_(stale)))
    db.execute(insert(PhoneOtp).values(phone=phone, attempts=0, sends=0, window_started_at=t).on_conflict_do_nothing())
    row = db.scalars(select(PhoneOtp).where(PhoneOtp.phone == phone).with_for_update()).one()
    if row.sent_at is not None and t < row.sent_at + RESEND_AFTER:
        raise too_many("otp_too_soon", "Код уже отправлен — новый можно запросить позже", row.sent_at + RESEND_AFTER - t)
    if t >= row.window_started_at + SEND_WINDOW:
        row.window_started_at, row.sends = t, 0
    if row.sends >= MAX_SENDS:
        raise too_many("otp_send_limit", "Слишком много SMS на этот номер — попробуйте позже", row.window_started_at + SEND_WINDOW - t)
    code = f"{secrets.randbelow(10**CODE_DIGITS):0{CODE_DIGITS}d}"
    row.code_hash, row.expires_at, row.attempts = _hash(phone, code), t + CODE_TTL, 0
    row.sends, row.sent_at = row.sends + 1, t
    total = limits.Rule(get_settings().sms_hourly_limit, limits.SMS_WINDOW)
    wait = limits.hit("sms_total", "all", total)  # засчитывается и при сбое провайдера — с запасом
    if wait is not None:
        raise too_many("sms_unavailable", "Отправка SMS временно приостановлена — попробуйте позже", wait, status=503)
    try:
        sms.send(phone, SMS_TEXT.format(code=code))
    except SmsError:
        db.rollback()  # отправки не было: ни код, ни счётчик не меняются
        raise unavailable("Не удалось отправить SMS — попробуйте позже") from None
    db.commit()
    return seconds(CODE_TTL), seconds(_next_send_in(row, t))


def check_code(db: Session, phone: str, code: str) -> None:
    """Верный код гасится (второй раз по нему не войти), строка остаётся заблокированной до коммита входа.
    Неверный — попытка засчитывается сразу (коммит), после MAX_ATTEMPTS код гасится."""
    t = security.now()
    row = db.scalars(select(PhoneOtp).where(PhoneOtp.phone == phone).with_for_update()).one_or_none()
    if row is None or row.code_hash is None or row.expires_at is None or row.expires_at <= t:
        raise _unauthorized("code_expired", "Код истёк, уже использован или не запрашивался — запросите новый")
    if hmac.compare_digest(row.code_hash, _hash(phone, code)):
        row.code_hash = row.expires_at = None
        return
    row.attempts += 1
    left = MAX_ATTEMPTS - row.attempts
    if left <= 0:
        row.code_hash = row.expires_at = None
    db.commit()
    if left <= 0:
        raise too_many("too_many_attempts", "Слишком много неверных попыток — запросите новый код", _next_send_in(row, t))
    raise _unauthorized("invalid_code", "Неверный код", {"attempts_left": left})


def _unauthorized(code: str, message: str, details: dict[str, int] | None = None) -> ApiError:
    return ApiError(401, code, message, details=details, headers={"WWW-Authenticate": "Bearer"})


def forget(db: Session, phone: str) -> None:
    """Удаление аккаунта: номер не должен остаться в базе."""
    db.execute(delete(PhoneOtp).where(PhoneOtp.phone == phone))
