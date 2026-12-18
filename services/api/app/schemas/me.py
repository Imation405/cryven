"""Профиль и цели обучения (ТЗ 3.1, 7.2)."""

from datetime import date, datetime
from typing import Literal

from pydantic import Field

from .common import Locale, Model, Slug

Provider = Literal["email", "phone", "apple", "google"]


class User(Model):
    id: int
    display_name: str | None
    email: str | None
    phone: str | None
    avatar_url: str | None
    locale: Locale
    timezone: str = Field(examples=["Asia/Tashkent"])
    is_guest: bool
    identities: list[Provider] = Field(description="Подключённые способы входа")
    created_at: datetime


class UserUpdate(Model):
    """Только переданные поля меняются."""

    display_name: str | None = Field(default=None, min_length=1, max_length=80)
    avatar_url: str | None = Field(default=None, max_length=500)
    locale: Locale | None = None
    timezone: str | None = Field(default=None, max_length=40, description="Часовой пояс IANA: от него считаются дни серии")


class Goals(Model):
    goal: Literal["understand", "ccna", "mikrotik", "job"] = Field(description="Цель из онбординга")
    track: Slug | None = Field(default=None, description="Выбранный трек")
    exam_date: date | None = None
    daily_minutes: Literal[5, 15, 30, 60]
    level_estimate: int | None = Field(default=None, ge=0, le=100, description="Оценка по входному тесту")
