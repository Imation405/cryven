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


def get_settings() -> Settings:
    return Settings(database_url=os.environ.get("CRYVEN_DATABASE_URL") or None,
                    sms_provider=os.environ.get("CRYVEN_SMS_PROVIDER") or None)
