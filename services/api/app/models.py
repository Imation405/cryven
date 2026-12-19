"""Модели БД. Таблицы появляются вместе с задачами: контент — A1.4, вход — A1.5, прогресс — A1.6."""

from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base

__all__ = ["Base", "ContentRelease", "ContentVersion", "ContentText"]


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
