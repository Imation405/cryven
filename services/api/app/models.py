"""Модели БД. Таблицы появляются вместе с задачами: контент — A1.4, вход — A1.5, прогресс — A1.6, коды SMS — A1.12."""

import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import BigInteger, Date, DateTime, Float, ForeignKey, Index, Integer, SmallInteger, String, Text, UniqueConstraint, Uuid, false, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base

__all__ = ["Base", "ContentRelease", "ContentVersion", "ContentText", "UserAccount", "AuthIdentity", "AuthSession", "PhoneOtp", "RateLimit", "UserGoals",
           "LearningEvent", "LessonProgress", "ScenarioView", "QuizAnswer", "TrainerSession", "XpEvent", "UserStreak", "StreakFreeze",
           "CardProgress", "CardReview"]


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


class PhoneOtp(Base):
    """Код входа по SMS (A1.12): одна строка на номер, код — только хешем. Строка переживает вход: в ней счётчик
    отправок для лимита. Удаляется при следующем запросе кода (кем угодно), когда с последней отправки прошло окно лимита,
    и при удалении аккаунта с этим номером."""

    __tablename__ = "phone_otps"
    phone: Mapped[str] = mapped_column(String(20), primary_key=True)
    code_hash: Mapped[str | None] = mapped_column(String(64), comment="NULL — действующего кода нет (использован или погашен)")
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    attempts: Mapped[int] = mapped_column(SmallInteger, comment="Неверные вводы текущего кода")
    sends: Mapped[int] = mapped_column(SmallInteger, comment="SMS в текущем окне лимита")
    window_started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), index=True, comment="Последняя отправка")


class RateLimit(Base):
    """Счётчик лимита запросов (A1.14) — фиксированное окно. key — SHA-256 от правила и субъекта (IP, e-mail),
    поэтому ни адресов, ни почты в таблице нет. Старые строки удаляются попутно (limits.py)."""

    __tablename__ = "rate_limits"
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    window_start: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    hits: Mapped[int] = mapped_column(Integer)


class UserGoals(Base):
    __tablename__ = "user_goals"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    goal: Mapped[str] = mapped_column(String(20))
    track: Mapped[str | None] = mapped_column(String(80))  # slug трека
    exam_date: Mapped[date | None] = mapped_column(Date)
    daily_minutes: Mapped[int] = mapped_column(SmallInteger, server_default="15")
    level_estimate: Mapped[int | None] = mapped_column(SmallInteger)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


# ---------- Прогресс и мотивация (A1.6, ТЗ 7.4, 7.5) ----------
# Источник правды — журнал learning_events; остальные таблицы — состояние, полученное применением событий.


class LearningEvent(Base):
    __tablename__ = "learning_events"
    __table_args__ = (UniqueConstraint("user_id", "client_event_id"), Index("ix_learning_events_user_server_ts", "user_id", "server_ts"))
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    client_event_id: Mapped[uuid.UUID] = mapped_column(Uuid)
    type: Mapped[str] = mapped_column(String(40))
    payload: Mapped[dict[str, Any]] = mapped_column(JSONB)
    client_ts: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    server_ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class LessonProgress(Base):
    __tablename__ = "lesson_progress"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    lesson: Mapped[str] = mapped_column(String(80), primary_key=True)
    version: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(12))  # started | completed
    last_block: Mapped[int] = mapped_column(SmallInteger)
    score_pct: Mapped[int | None] = mapped_column(SmallInteger)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), comment="Время события, давшего текущее состояние")


class ScenarioView(Base):
    __tablename__ = "scenario_views"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    scenario: Mapped[str] = mapped_column(String(80), primary_key=True)
    completed: Mapped[bool]
    views: Mapped[int] = mapped_column(Integer)
    last_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class QuizAnswer(Base):
    __tablename__ = "quiz_answers"
    __table_args__ = (Index("ix_quiz_answers_user_created", "user_id", "created_at"),)
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    question: Mapped[str] = mapped_column(String(80), index=True)
    context: Mapped[str] = mapped_column(String(10))
    context_id: Mapped[str | None] = mapped_column(String(80))
    answer: Mapped[Any] = mapped_column(JSONB)
    is_correct: Mapped[bool]
    time_ms: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class TrainerSession(Base):
    __tablename__ = "trainer_sessions"
    __table_args__ = (Index("ix_trainer_sessions_user_skill", "user_id", "skill"),)
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    skill: Mapped[str] = mapped_column(String(30))
    mode: Mapped[str] = mapped_column(String(10))
    correct: Mapped[int] = mapped_column(SmallInteger)
    total: Mapped[int] = mapped_column(SmallInteger)
    duration_s: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class XpEvent(Base):
    """Журнал XP (только добавление). source_id — slug для разовых наград (урок, сценарий), id события — для остальных."""

    __tablename__ = "xp_events"
    __table_args__ = (UniqueConstraint("user_id", "source", "source_id"), Index("ix_xp_events_user_created", "user_id", "created_at"))
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    source: Mapped[str] = mapped_column(String(20))  # lesson | scenario | quiz | trainer | card
    source_id: Mapped[str] = mapped_column(String(80))
    amount: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), comment="Время события, за которое начислено")


class UserStreak(Base):
    """Заморозки серии. Сама серия считается по дням learning_events и streak_freezes."""

    __tablename__ = "user_streaks"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    freezes_left: Mapped[int] = mapped_column(SmallInteger, default=0, server_default="0")
    freeze_awarded_on: Mapped[date | None] = mapped_column(Date)


class StreakFreeze(Base):
    """День, пропуск которого закрыт заморозкой: серия идёт через него, но длину не увеличивает."""

    __tablename__ = "streak_freezes"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)


# ---------- Карточки FSRS (A1.7, ТЗ 3.11, 7.4) ----------


class CardProgress(Base):
    """Текущее состояние карточки — результат применения всех её оценок по порядку (card_reviews)."""

    __tablename__ = "card_progress"
    __table_args__ = (Index("ix_card_progress_user_due", "user_id", "due_at"),)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    card: Mapped[str] = mapped_column(String(80), primary_key=True)
    state: Mapped[str] = mapped_column(String(10))  # new | learning | review | relearning
    stability: Mapped[float | None] = mapped_column(Float)
    difficulty: Mapped[float | None] = mapped_column(Float)
    reps: Mapped[int] = mapped_column(Integer)
    lapses: Mapped[int] = mapped_column(Integer)
    due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_review_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    first_review_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), comment="Для лимита новых карточек в день")


class CardReview(Base):
    __tablename__ = "card_reviews"
    __table_args__ = (Index("ix_card_reviews_user_card", "user_id", "card", "reviewed_at"),)
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    card: Mapped[str] = mapped_column(String(80))
    client_event_id: Mapped[uuid.UUID] = mapped_column(Uuid)
    rating: Mapped[int] = mapped_column(SmallInteger)
    elapsed_days: Mapped[int] = mapped_column(Integer)
    scheduled_days: Mapped[int] = mapped_column(Integer)
    reviewed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
