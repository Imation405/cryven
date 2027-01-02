"""Синхронизация событий и сводный прогресс (ТЗ 3.14, 3.18, 7.4). Правила — docstring app/schemas/sync.py.

Каждое принятое событие пишется в learning_events и применяется к состоянию. Применение не зависит от порядка
прихода: «последняя запись по времени события» для состояния, сумма для счётчиков, разовые XP — по уникальному ключу.
Поэтому перенос гостя в аккаунт — это повторное применение его журнала к аккаунту.
"""

from datetime import datetime, timedelta
from uuid import UUID

from pydantic import TypeAdapter
from sqlalchemy import Select, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from . import gamification as gm
from . import security
from .cards import apply_review
from .content_store import Snapshot
from .models import ContentVersion, LearningEvent, LessonProgress, QuizAnswer, ScenarioView, TrainerSession, UserAccount, XpEvent
from .schemas.progress import LessonState, ProgressSummary, ScenarioState, Streak, TrainerStat
from .schemas.sync import (
    CardReviewEvent, LessonCompleteEvent, LessonProgressEvent, QuizAnswerEvent, RejectedEvent, ScenarioViewEvent, SyncEvent,
    SyncResponse, TrainerSessionEvent, UnknownEvent,
)

# Копия TRAINER_SKILLS из @cryven/content-schema; совпадение проверяет тест.
TRAINER_SKILLS = frozenset({
    "bin_dec", "ipv4_network", "ipv4_broadcast", "ipv4_host_range", "ipv4_host_count",
    "mask_prefix", "wildcard", "subnet_split", "vlsm", "summarize",
    "ipv6_compress", "ipv6_type", "ipv6_eui64", "ipv6_prefix",
})
FUTURE_SKEW = timedelta(minutes=5)
KnownEvent = LessonProgressEvent | LessonCompleteEvent | QuizAnswerEvent | ScenarioViewEvent | TrainerSessionEvent | CardReviewEvent
_events = TypeAdapter(SyncEvent)


class Checker:
    """Проверка события против опубликованного контента. Возвращает код отказа или None."""

    def __init__(self, db: Session, snap: Snapshot, now: datetime):
        self.snap, self.now = snap, now
        self.cards = {c["id"] for _, d in snap.all("deck") for c in d.data["cards"]}
        # Версии уроков, которые когда-либо публиковались: клиент может быть на прошлой версии.
        self.lesson_versions = {(slug, v) for slug, v in db.execute(_lesson_versions())}

    def reject(self, ev: SyncEvent) -> RejectedEvent | None:
        def no(code: str, msg: str) -> RejectedEvent:
            return RejectedEvent(client_event_id=ev.client_event_id, code=code, message=msg)  # type: ignore[arg-type]

        if isinstance(ev, UnknownEvent):
            return no("unknown_type", f"Тип события {ev.type} неизвестен серверу")
        if ev.client_ts > self.now + FUTURE_SKEW:
            return no("future_timestamp", "Время события в будущем — проверьте часы устройства")
        items = self.snap.items
        match ev:
            case LessonProgressEvent() | LessonCompleteEvent():
                p = ev.payload
                if p.lesson not in items.get("lesson", {}):
                    return no("unknown_content", f"Урок {p.lesson} не опубликован")
                if (p.lesson, p.version) not in self.lesson_versions:
                    return no("unknown_version", f"Версии {p.version} урока {p.lesson} нет")
            case QuizAnswerEvent() if ev.payload.question not in items.get("question", {}):
                return no("unknown_content", f"Вопрос {ev.payload.question} не опубликован")
            case ScenarioViewEvent() if ev.payload.scenario not in items.get("scenario", {}):
                return no("unknown_content", f"Сценарий {ev.payload.scenario} не опубликован")
            case TrainerSessionEvent() if ev.payload.skill not in TRAINER_SKILLS:
                return no("unknown_content", f"Навыка тренажёра {ev.payload.skill} нет")
            case CardReviewEvent() if ev.payload.card not in self.cards:
                return no("unknown_content", f"Карточка {ev.payload.card} не опубликована")
        return None


def _lesson_versions() -> Select[tuple[str, int]]:
    return select(ContentVersion.slug, ContentVersion.version).where(ContentVersion.kind == "lesson", ContentVersion.data.is_not(None))


def sync(db: Session, user: UserAccount, events: list[SyncEvent], snap: Snapshot) -> SyncResponse:
    t = security.now()
    db.scalars(select(UserAccount).where(UserAccount.id == user.id).with_for_update()).one()  # пачки одного пользователя — по очереди
    checker = Checker(db, snap, t)
    ids = [e.client_event_id for e in events]
    seen = set(db.scalars(select(LearningEvent.client_event_id).where(LearningEvent.user_id == user.id, LearningEvent.client_event_id.in_(ids))))
    accepted: list[UUID] = []
    duplicates: list[UUID] = []
    rejected: list[RejectedEvent] = []
    for _, ev in sorted(enumerate(events), key=lambda x: (x[1].client_ts, x[0])):
        if ev.client_event_id in seen:
            duplicates.append(ev.client_event_id)
            continue
        if (r := checker.reject(ev)) is not None:
            rejected.append(r)
            continue
        seen.add(ev.client_event_id)
        record(db, user, ev)  # type: ignore[arg-type]
        accepted.append(ev.client_event_id)
    gm.settle_streak(db, user, t)
    return SyncResponse(accepted=accepted, duplicates=duplicates, rejected=rejected, server_time=t, progress=summary(db, user, snap))


def record(db: Session, user: UserAccount, ev: KnownEvent) -> None:
    db.add(LearningEvent(user_id=user.id, client_event_id=ev.client_event_id, type=ev.type,
                         payload=ev.payload.model_dump(mode="json"), client_ts=ev.client_ts))
    apply(db, user, ev)


def apply(db: Session, user: UserAccount, ev: KnownEvent) -> None:
    ts, eid = ev.client_ts, str(ev.client_event_id)
    match ev:
        case LessonProgressEvent(payload=p):
            row = _lesson(db, user, p.lesson, p.version, ts)
            if ts >= row.updated_at:
                row.version, row.last_block, row.updated_at = p.version, p.block, ts
        case LessonCompleteEvent(payload=p):
            row = _lesson(db, user, p.lesson, p.version, ts)
            row.status = "completed"  # завершённый урок обратно не становится начатым
            row.completed_at = min(row.completed_at or ts, ts)
            if ts >= row.updated_at:
                row.version, row.updated_at = p.version, ts
                if p.score_pct is not None:
                    row.score_pct = p.score_pct
            gm.award(db, user, "lesson", p.lesson, gm.lesson_xp(p.score_pct), ts)
        case ScenarioViewEvent(payload=p):
            sv = db.get(ScenarioView, (user.id, p.scenario))
            if sv is None:
                sv = ScenarioView(user_id=user.id, scenario=p.scenario, completed=False, views=0, last_at=ts)
                db.add(sv)
            sv.views += 1
            sv.completed = sv.completed or p.completed
            sv.last_at = max(sv.last_at, ts)
            if p.completed:
                gm.award(db, user, "scenario", p.scenario, gm.SCENARIO_XP, ts)
        case QuizAnswerEvent(payload=p):
            db.add(QuizAnswer(user_id=user.id, question=p.question, context=p.context, context_id=p.context_id,
                              answer=p.model_dump(mode="json")["answer"], is_correct=p.correct, time_ms=p.time_ms, created_at=ts))
            if p.correct and p.context != "lesson":  # в уроке XP даёт его завершение
                gm.award_capped(db, user, "quiz", eid, 1, ts)
        case TrainerSessionEvent(payload=p):
            db.add(TrainerSession(user_id=user.id, skill=p.skill, mode=p.mode, correct=p.correct, total=p.total,
                                  duration_s=p.duration_s, created_at=ts))
            gm.award_capped(db, user, "trainer", eid, p.correct, ts)
        case CardReviewEvent(payload=p):
            apply_review(db, user, p.card, p.rating, ts, ev.client_event_id)
    db.flush()


def _lesson(db: Session, user: UserAccount, lesson: str, version: int, ts: datetime) -> LessonProgress:
    row = db.get(LessonProgress, (user.id, lesson))
    if row is None:
        row = LessonProgress(user_id=user.id, lesson=lesson, version=version, status="started", last_block=0,
                             started_at=ts, updated_at=ts)
        db.add(row)
    row.started_at = min(row.started_at, ts)
    return row


def replay(db: Session, source: UserAccount, target: UserAccount) -> None:
    """Перенос журнала гостя в аккаунт: события применяются к аккаунту так же, как при синхронизации.
    Событие с тем же client_event_id у аккаунта уже есть — пропускается."""
    have = set(db.scalars(select(LearningEvent.client_event_id).where(LearningEvent.user_id == target.id)))
    rows = db.scalars(select(LearningEvent).where(LearningEvent.user_id == source.id).order_by(LearningEvent.client_ts, LearningEvent.id)).all()
    for r in rows:
        if r.client_event_id in have:
            continue
        ev = _events.validate_python({"client_event_id": r.client_event_id, "client_ts": r.client_ts, "type": r.type, "payload": r.payload})
        record(db, target, ev)  # type: ignore[arg-type]


def summary(db: Session, user: UserAccount, snap: Snapshot) -> ProgressSummary:
    t = security.now()
    state, active, frozen = gm.settle_streak(db, user, t)
    today = gm.local_day(user, t)
    start, end = gm.day_bounds(user, today)
    xp_total = db.scalar(select(func.coalesce(func.sum(XpEvent.amount), 0)).where(XpEvent.user_id == user.id)) or 0
    xp_today = db.scalar(select(func.coalesce(func.sum(XpEvent.amount), 0)).where(
        XpEvent.user_id == user.id, XpEvent.created_at >= start, XpEvent.created_at < end)) or 0
    level = gm.level_for(xp_total)

    lessons = {
        r.lesson: LessonState(status=r.status, version=r.version, last_block=r.last_block, score_pct=r.score_pct, updated_at=r.updated_at)  # type: ignore[arg-type]
        for r in db.scalars(select(LessonProgress).where(LessonProgress.user_id == user.id))
    }
    scenarios = {
        r.scenario: ScenarioState(completed=r.completed, views=r.views)
        for r in db.scalars(select(ScenarioView).where(ScenarioView.user_id == user.id))
    }
    trainers = {}
    agg = select(
        TrainerSession.skill, func.count(), func.sum(TrainerSession.total), func.sum(TrainerSession.correct), func.sum(TrainerSession.duration_s),
        func.max(TrainerSession.correct).filter(TrainerSession.mode == "sprint"),
    ).where(TrainerSession.user_id == user.id).group_by(TrainerSession.skill)
    for skill, _, total, correct, duration, best in db.execute(agg):
        trainers[skill] = TrainerStat(attempts=total, correct=correct, avg_ms=duration * 1000 // total if total else None, best_sprint=best)

    return ProgressSummary(
        xp_total=xp_total, xp_today=xp_today, level=level, next_level_at=gm.level_threshold(level + 1),
        streak=Streak(current=gm.compute_streak(active, today, frozen), best=gm.best_streak(active, frozen),
                      last_active_date=max(active) if active else None, freezes_left=state.freezes_left, active_today=today in active),
        lessons=lessons, scenarios=scenarios, trainers=trainers, objectives=_mastery(snap, lessons),
    )


def _mastery(snap: Snapshot, lessons: dict[str, LessonState]) -> dict[str, float]:
    """Освоение пункта программы (v1): доля завершённых уроков с этим пунктом среди опубликованных."""
    total: dict[str, int] = {}
    done: dict[str, int] = {}
    for slug, item in snap.all("lesson"):
        for obj in item.data["objectives"]:
            total[obj] = total.get(obj, 0) + 1
            if slug in lessons and lessons[slug].status == "completed":
                done[obj] = done.get(obj, 0) + 1
    return {obj: round(done.get(obj, 0) / n, 3) for obj, n in sorted(total.items())}
