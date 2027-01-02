"""Отправка SMS (A1.12). Провайдер — за интерфейсом SmsSender; настоящего пока нет (выбор провайдера — отдельно).

CRYVEN_SMS_PROVIDER:
- не задан — SMS не отправляются, `POST /v1/auth/phone/otp` отвечает 503 `sms_unavailable`;
- `stub` — заглушка для разработки и тестов: сообщение пишется в лог сервера и в STUB_OUTBOX, никуда не уходит.
  На боевом сервере заглушку не включать: код в логе — вход в чужой аккаунт для любого, кто читает лог.

Новый провайдер — класс с методом send и ветка в get_sms; ошибку отправки он сообщает исключением SmsError.
"""

import logging
from dataclasses import dataclass
from typing import Protocol

from .config import get_settings
from .errors import ApiError

log = logging.getLogger("cryven.sms")


class SmsError(Exception):
    """Провайдер не принял сообщение (сеть, баланс, номер). Код тогда не считается отправленным."""


class SmsSender(Protocol):
    def send(self, phone: str, text: str) -> None: ...


@dataclass(frozen=True)
class Sms:
    phone: str
    text: str


STUB_OUTBOX: list[Sms] = []  # последние сообщения заглушки — для тестов и ручной проверки
_OUTBOX_KEEP = 100


class StubSms:
    def send(self, phone: str, text: str) -> None:
        STUB_OUTBOX.append(Sms(phone, text))
        del STUB_OUTBOX[:-_OUTBOX_KEEP]
        # номер в логе — только последние цифры (ТЗ 4: логи без персональных данных)
        log.warning("SMS-заглушка, никуда не отправлено: …%s ← %s", phone[-2:], text)


def unavailable(message: str) -> ApiError:
    return ApiError(503, "sms_unavailable", message)


def get_sms() -> SmsSender:
    """Зависимость FastAPI; тесты подменяют её через app.dependency_overrides."""
    name = get_settings().sms_provider
    if name == "stub":
        return StubSms()
    if name is None:
        raise unavailable("Отправка SMS не настроена (CRYVEN_SMS_PROVIDER)")
    raise unavailable(f"Неизвестный провайдер SMS в CRYVEN_SMS_PROVIDER: {name}")
