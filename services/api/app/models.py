"""Модели БД. Таблицы появляются вместе с задачами: контент — A1.4, вход — A1.5, прогресс — A1.6."""

from datetime import date, datetime
from typing import Any

from sqlalchemy import BigInteger, Date, DateTime, ForeignKey, Integer, SmallInteger, String, Text, UniqueConstraint, false, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base

__all__ = ["Base", "ContentRelease", "ContentVersion", "ContentText", "UserAccount", "AuthIdentity", "AuthSession", "UserGoals"]


class ContentRelease(Base):
    """Импорт, который что-то изменил. Номер последнего — `content_version` в манифесте."""

    __tablename__ = "content_releases"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    drafts: Mapped[bool] = mapped_column(comment="Импорт с черновиками (--drafts), для разработки")
    stats: Mapped[dict[str, Any]] = mapped_column(JSONB)


class ContentVersion(Base):
    """Версии единиц контента в том виде, в каком их отдаёт API. Текущая — с наибольшим version.

    data = NULL — единица снята с публикации (удалена из content/ или стала черновиком).
    """

    __tablename__ = "content_versions"
    kind: Mapped[str] = mapped_column(String(16), primary_key=True)  # track, lesson, question, deck, scenario, glossary
    slug: Mapped[str] = mapped_column(String(80), primary_key=True)
    version: Mapped[int] = mapped_column(Integer, primary_key=True)
    release_id: Mapped[int] = mapped_column(ForeignKey("content_releases.id"), index=True)
    hash: Mapped[str | None] = mapped_column(String(64))
    data: Mapped[dict[str, Any] | None] = mapped_column(JSONB)


class ContentText(Base):
    """Тексты контента. version — версия языка, в которой строка последний раз изменилась; text = NULL — удалена."""

    __tablename__ = "content_texts"
    locale: Mapped[str] = mapped_column(String(8), primary_key=True)
    key: Mapped[str] = mapped_column(String(200), primary_key=True)
    version: Mapped[int] = mapped_column(Integer)
    text: Mapped[str | None] = mapped_column(Text)


# ---------- Пользователи и вход (A1.5, ТЗ 7.2) ----------


class UserAccount(Base):
    """Удаление аккаунта: персональные данные стираются, способы входа и сессии удаляются, строка остаётся с deleted_at."""

    __tablename__ = "users"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    display_name: Mapped[str | None] = mapped_column(String(80))
    email: Mapped[str | None] = mapped_column(String(254), unique=True)
    phone: Mapped[str | None] = mapped_column(String(20), unique=True)
    password_hash: Mapped[str | None] = mapped_column(String(255))
    avatar_url: Mapped[str | None] = mapped_column(Text)
    locale: Mapped[str] = mapped_column(String(5), default="ru", server_default="ru")
    timezone: Mapped[str] = mapped_column(String(40), default="Asia/Tashkent", server_default="Asia/Tashkent")
    role: Mapped[str] = mapped_column(String(16), default="learner", server_default="learner")
    is_guest: Mapped[bool] = mapped_column(default=False, server_default=false())
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class AuthIdentity(Base):
    """Способ входа: provider email|phone|apple|google, subject — почта, номер или id у провайдера."""

    __tablename__ = "auth_identities"
    __table_args__ = (UniqueConstraint("provider", "subject"),)
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    provider: Mapped[str] = mapped_column(String(16))
    subject: Mapped[str] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class AuthSession(Base):
    """Сессия устройства. Токены хранятся только хешами; prev_refresh_hash — для повтора и обнаружения кражи."""

    __tablename__ = "auth_sessions"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    access_hash: Mapped[str] = mapped_column(String(64), unique=True)
    access_expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    refresh_hash: Mapped[str] = mapped_column(String(64), unique=True)
    prev_refresh_hash: Mapped[str | None] = mapped_column(String(64), index=True)
    rotated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    platform: Mapped[str] = mapped_column(String(10))
    app_version: Mapped[str] = mapped_column(String(20))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class UserGoals(Base):
    __tablename__ = "user_goals"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    goal: Mapped[str] = mapped_column(String(20))
    track: Mapped[str | None] = mapped_column(String(80))  # slug трека
    exam_date: Mapped[date | None] = mapped_column(Date)
    daily_minutes: Mapped[int] = mapped_column(SmallInteger, server_default="15")
    level_estimate: Mapped[int | None] = mapped_column(SmallInteger)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
