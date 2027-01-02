"""Настройки только из переменных окружения (ТЗ 4: секреты не в репозитории)."""

import os
from dataclasses import dataclass

API_VERSION = "1.0.0-draft.1"


@dataclass(frozen=True)
class Settings:
    # postgresql+psycopg://USER@/cryven_dev?host=/var/run/postgresql — пример в .env.example
    database_url: str | None
    # Провайдер SMS для входа по телефону (app/sms.py): не задан — вход по телефону отвечает 503; stub — заглушка
    sms_provider: str | None
    # Общий лимит SMS на все номера за час (защита от накрутки SMS с множества адресов); CRYVEN_SMS_HOURLY_LIMIT
    sms_hourly_limit: int
    # Вход через Apple и Google (app/oidc.py): допустимые `aud` ID-токена через запятую; пусто — вход отвечает 503.
    # Apple — bundle id приложения (и Services ID для веба), Google — OAuth client id (веб, iOS, Android).
    apple_client_ids: frozenset[str]
    google_client_ids: frozenset[str]


def _ids(name: str) -> frozenset[str]:
    return frozenset(x.strip() for x in os.environ.get(name, "").split(",") if x.strip())


def get_settings() -> Settings:
    return Settings(database_url=os.environ.get("CRYVEN_DATABASE_URL") or None,
                    sms_provider=os.environ.get("CRYVEN_SMS_PROVIDER") or None,
                    sms_hourly_limit=int(os.environ.get("CRYVEN_SMS_HOURLY_LIMIT") or 500),
                    apple_client_ids=_ids("CRYVEN_APPLE_CLIENT_IDS"), google_client_ids=_ids("CRYVEN_GOOGLE_CLIENT_IDS"))
