"""Офлайн-синхронизация: события из очереди клиента (ТЗ 3.18, 7.4 `learning_events`).

Правила:
- идемпотентность по `client_event_id`: повторно присланное событие попадает в `duplicates` и не применяется второй раз;
- события применяются в порядке `client_ts`; состояние (где остановился в уроке, статус) — «последняя запись по
  времени события», при этом завершённый урок не становится снова начатым; XP и статистика — сумма;
- XP начисляет сервер по своим правилам, клиент его не присылает (правила — `docs/CONTRACTS.md`, раздел 2);
- день события (для серии и дневных лимитов XP) — дата `client_ts` в часовом поясе пользователя (`/v1/me`);
- отклоняются по одному (`rejected`), не ломая пачку: неизвестный тип, время из будущего (больше чем на 5 минут
  вперёд от `server_time`), неизвестный или неопубликованный контент, неизвестная версия.
"""

from datetime import datetime
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import AwareDatetime, ConfigDict, Discriminator, Field, Tag, model_validator
from pydantic.json_schema import SkipJsonSchema

from .common import Model, Slug
from .progress import ProgressSummary


class EventBase(Model):
    client_event_id: UUID = Field(description="Создаётся на устройстве один раз; при повторной отправке тот же")
    client_ts: AwareDatetime = Field(description="Время события на устройстве, ISO 8601 с часовым поясом (без пояса — 422)")


class LessonProgress(Model):
    lesson: Slug
    version: int = Field(ge=1)
    block: int = Field(ge=0, description="Индекс блока, до которого дошёл")


class LessonComplete(Model):
    lesson: Slug
    version: int = Field(ge=1)
    score_pct: int | None = Field(default=None, ge=0, le=100, description="Итог мини-квиза")


class QuizAnswer(Model):
    question: Slug
    context: Literal["lesson", "test", "daily"]
    context_id: Slug | None = Field(default=None, description="id урока или теста")
    answer: str | list[str] | list[tuple[str, str]] = Field(description="Как в `checkAnswer` из `@cryven/content-schema`")
    correct: bool = Field(description="Результат `checkAnswer` на клиенте")
    time_ms: int = Field(ge=0)


class ScenarioView(Model):
    scenario: Slug
    completed: bool = Field(description="Досмотрел до конца")


class TrainerSession(Model):
    skill: str = Field(max_length=30, examples=["ipv4_network"])
    mode: Literal["practice", "sprint", "daily"]
    correct: int = Field(ge=0)
    total: int = Field(ge=0)
    duration_s: int = Field(ge=0)

    @model_validator(mode="after")
    def _correct_le_total(self) -> "TrainerSession":
        if self.correct > self.total:
            raise ValueError("correct не может быть больше total")
        return self


class CardReview(Model):
    card: Slug
    rating: Literal[1, 2, 3, 4] = Field(description="1 — Снова, 2 — Трудно, 3 — Хорошо, 4 — Легко")


class LessonProgressEvent(EventBase):
    type: Literal["lesson.progress"]
    payload: LessonProgress


class LessonCompleteEvent(EventBase):
    type: Literal["lesson.complete"]
    payload: LessonComplete


class QuizAnswerEvent(EventBase):
    type: Literal["quiz.answer"]
    payload: QuizAnswer


class ScenarioViewEvent(EventBase):
    type: Literal["scenario.view"]
    payload: ScenarioView


class TrainerSessionEvent(EventBase):
    type: Literal["trainer.session"]
    payload: TrainerSession


class CardReviewEvent(EventBase):
    type: Literal["card.review"]
    payload: CardReview


class UnknownEvent(EventBase):
    """Тип, которого сервер не знает (клиент новее сервера). Не ломает пачку — отклоняется отдельно."""

    model_config = ConfigDict(extra="allow")
    type: str
    payload: dict[str, Any] = Field(default_factory=dict)


EVENT_TYPES: dict[str, type[EventBase]] = {
    "lesson.progress": LessonProgressEvent,
    "lesson.complete": LessonCompleteEvent,
    "quiz.answer": QuizAnswerEvent,
    "scenario.view": ScenarioViewEvent,
    "trainer.session": TrainerSessionEvent,
    "card.review": CardReviewEvent,
}


def _event_tag(v: Any) -> str:
    t = v.get("type") if isinstance(v, dict) else getattr(v, "type", None)
    return t if t in EVENT_TYPES else "unknown"


# UnknownEvent не попадает в OpenAPI: клиент отправляет только известные типы (oneOf однозначен),
# а сервер всё равно принимает чужой тип и отклоняет его поштучно (`rejected`, код unknown_type).
SyncEvent = Annotated[
    Annotated[LessonProgressEvent, Tag("lesson.progress")]
    | Annotated[LessonCompleteEvent, Tag("lesson.complete")]
    | Annotated[QuizAnswerEvent, Tag("quiz.answer")]
    | Annotated[ScenarioViewEvent, Tag("scenario.view")]
    | Annotated[TrainerSessionEvent, Tag("trainer.session")]
    | Annotated[CardReviewEvent, Tag("card.review")]
    | SkipJsonSchema[Annotated[UnknownEvent, Tag("unknown")]],
    Discriminator(_event_tag),
]


class SyncRequest(Model):
    events: list[SyncEvent] = Field(max_length=500, description="В порядке создания на устройстве; не больше 500 за раз")


class RejectedEvent(Model):
    client_event_id: UUID
    code: Literal["unknown_type", "future_timestamp", "unknown_content", "unknown_version"]
    message: str


class SyncResponse(Model):
    accepted: list[UUID]
    duplicates: list[UUID] = Field(description="Уже были приняты раньше — удалить из очереди, как и accepted")
    rejected: list[RejectedEvent] = Field(description="Не будут приняты никогда — удалить из очереди и сообщить в аналитику")
    server_time: datetime
    progress: ProgressSummary = Field(description="Прогресс после применения пачки")
