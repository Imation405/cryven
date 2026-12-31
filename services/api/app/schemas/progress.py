"""Сводный прогресс, XP и серии (ТЗ 3.14, 7.4, 7.5)."""

from datetime import date, datetime
from typing import Literal

from pydantic import Field

from .common import Model, Slug


class LessonState(Model):
    status: Literal["started", "completed"]
    version: int
    last_block: int = Field(ge=0, description="Блок, с которого продолжать")
    score_pct: int | None = Field(ge=0, le=100)
    updated_at: datetime


class ScenarioState(Model):
    completed: bool
    views: int


class TrainerStat(Model):
    attempts: int
    correct: int
    avg_ms: int | None
    best_sprint: int | None = Field(description="Лучший результат спринта (60 с)")


class Streak(Model):
    current: int = Field(description="Дней подряд, включая сегодня (если сегодня уже учился) или до вчера")
    best: int
    last_active_date: date | None = Field(description="По часовому поясу пользователя")
    freezes_left: int = Field(description="Заморозки: +1 за каждые 7 дней серии, не больше 2; закрывают пропуск автоматически")
    active_today: bool = Field(description="Сегодня уже было учебное действие (иначе серия под угрозой)")


class ProgressSummary(Model):
    xp_total: int
    xp_today: int = Field(description="XP за сегодня (по часовому поясу пользователя)")
    level: int = Field(description="Уровень L достигается при 25·L·(L−1) XP: 0, 50, 150, 300, 500…")
    next_level_at: int = Field(description="Сколько всего XP нужно для следующего уровня")
    streak: Streak
    lessons: dict[Slug, LessonState]
    scenarios: dict[Slug, ScenarioState]
    trainers: dict[str, TrainerStat] = Field(description="По навыкам тренажёров")
    objectives: dict[str, float] = Field(description="Освоение пунктов программы, 0..1", examples=[{"basics:2.1": 0.6}])


class CardState(Model):
    card: Slug
    state: Literal["new", "learning", "review", "relearning"]
    due_at: datetime | None
    stability: float | None
    difficulty: float | None
    lapses: int
    last_review_at: datetime | None


class CardsDue(Model):
    due: list[CardState] = Field(description="Карточки к повторению, раньше срок — раньше в списке")
    new_available: int = Field(description="Сколько новых карточек можно добавить сегодня")
