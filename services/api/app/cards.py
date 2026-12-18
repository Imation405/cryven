"""Карточки с интервальным повторением (ТЗ 3.11): оценки → FSRS, очередь, XP.

Состояние карточки — результат применения всех её оценок по времени (card_reviews). Оценка, пришедшая из офлайна
позже более новой, вставляется в историю, и состояние пересчитывается — порядок прихода не важен.

Новые карточки открываются автоматически: из блоков `cards` пройденного урока и карточки колоды с `lesson` этого
урока, в порядке прохождения уроков. Начать в день можно не больше DAILY_NEW_CARDS новых.

XP (по образцу Lumo) — только за карточку, которую пора повторять (или новую): Снова 1, Трудно 2, Хорошо и Легко 3;
повтор ещё «не созревшей» карточки XP не даёт, иначе одну карточку можно «прокликивать» ради очков.
"""

from datetime import datetime
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import fsrs
from . import gamification as gm
from .content_store import Snapshot
from .models import CardProgress, CardReview, LessonProgress, UserAccount
from .schemas.progress import CardsDue, CardState

REVIEW_XP = {fsrs.AGAIN: 1, fsrs.HARD: 2, fsrs.GOOD: 3, fsrs.EASY: 3}
DAILY_NEW_CARDS = 20


def apply_review(db: Session, user: UserAccount, card: str, rating: int, at: datetime, event_id: UUID) -> None:
    db.add(CardReview(user_id=user.id, card=card, client_event_id=event_id, rating=rating, elapsed_days=0, scheduled_days=0, reviewed_at=at))
    db.flush()
    history = db.scalars(
        select(CardReview).where(CardReview.user_id == user.id, CardReview.card == card).order_by(CardReview.reviewed_at, CardReview.id)
    ).all()
    state, due_for_this = fsrs.CardState(), False
    for r in history:
        was_due = state.due is None or state.due <= r.reviewed_at
        state = fsrs.review(state, r.rating, r.reviewed_at)
        r.elapsed_days, r.scheduled_days = state.elapsed_days, state.scheduled_days
        if r.client_event_id == event_id:
            due_for_this = was_due
    row = db.get(CardProgress, (user.id, card)) or CardProgress(user_id=user.id, card=card)
    row.state, row.stability, row.difficulty, row.reps, row.lapses = state.state, state.stability, state.difficulty, state.reps, state.lapses
    row.due_at, row.last_review_at, row.first_review_at = state.due, state.last_review, history[0].reviewed_at
    db.add(row)
    if due_for_this:
        gm.award(db, user, "card", str(event_id), REVIEW_XP[rating], at)


def unlocked_cards(db: Session, user: UserAccount, snap: Snapshot) -> list[str]:
    """Карточки пройденных уроков в порядке прохождения (уроки — по времени завершения, внутри — по блокам)."""
    by_lesson: dict[str, list[str]] = {}
    for _, deck in snap.all("deck"):
        for c in deck.data["cards"]:
            if c.get("lesson"):
                by_lesson.setdefault(c["lesson"], []).append(c["id"])
    done = db.scalars(
        select(LessonProgress.lesson).where(LessonProgress.user_id == user.id, LessonProgress.status == "completed")
        .order_by(LessonProgress.completed_at, LessonProgress.lesson)
    )
    out: dict[str, None] = {}  # упорядоченное множество
    lessons = snap.items.get("lesson", {})
    for lesson in done:
        if lesson in lessons:
            for blk in lessons[lesson].data["blocks"]:
                out |= dict.fromkeys(blk.get("cards", []) if blk["type"] == "cards" else [])
        out |= dict.fromkeys(by_lesson.get(lesson, []))
    return list(out)


def due_queue(db: Session, user: UserAccount, snap: Snapshot, now: datetime, limit: int) -> CardsDue:
    visible = {c["id"] for _, d in snap.all("deck") for c in d.data["cards"]}
    rows = db.scalars(
        select(CardProgress).where(CardProgress.user_id == user.id, CardProgress.due_at <= now).order_by(CardProgress.due_at, CardProgress.card)
    ).all()
    due = [
        CardState(card=r.card, state=r.state, due_at=r.due_at, stability=r.stability, difficulty=r.difficulty,  # type: ignore[arg-type]
                  lapses=r.lapses, last_review_at=r.last_review_at)
        for r in rows if r.card in visible
    ][:limit]
    start, end = gm.day_bounds(user, gm.local_day(user, now))
    started_today = db.scalar(select(func.count()).select_from(CardProgress).where(
        CardProgress.user_id == user.id, CardProgress.first_review_at >= start, CardProgress.first_review_at < end)) or 0
    seen = set(db.scalars(select(CardProgress.card).where(CardProgress.user_id == user.id)))
    fresh = [c for c in unlocked_cards(db, user, snap) if c not in seen and c in visible]
    new_available = min(max(DAILY_NEW_CARDS - started_today, 0), len(fresh))
    due += [
        CardState(card=c, state="new", due_at=None, stability=None, difficulty=None, lapses=0, last_review_at=None)
        for c in fresh[: min(new_available, limit - len(due))]
    ]
    return CardsDue(due=due, new_available=new_available)
