"""XP, уровни, серия дней и заморозки — по образцу Lumo (ТЗ 3.14, 4: «бэкенд по образцу Lumo»).

XP (начисляет только сервер, по событиям синхронизации):
- урок завершён — 10 + балл мини-квиза / 10 (до +10), один раз за урок;
- сценарий досмотрен — 5, один раз за сценарий;
- верный ответ вне урока (тест, ежедневный вызов) — 1, не больше 30 в день;
- тренажёр — 1 за верную задачу, не больше 30 в день (иначе одну задачу можно «прокликивать» ради очков);
- карточка, которую пора повторять (или новая): Снова 1, Трудно 2, Хорошо и Легко 3 (app/cards.py).

Уровень L достигается при 25·L·(L−1) XP всего: 0, 50, 150, 300, 500…

Серия — подряд идущие дни с учебным действием (любое принятое событие) в часовом поясе пользователя.
Сегодня ещё не учился — серия считается до вчера (день не закончился). Заморозки:
- каждые 7 дней серии (7, 14, 21…) дают одну, держать можно не больше двух;
- пропуск закрывается заморозками автоматически, только если их хватает на весь пропуск;
- замороженный день держит серию, но длину не увеличивает.
"""

import math
from collections.abc import Iterable
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import Date, cast, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from .models import LearningEvent, StreakFreeze, UserAccount, UserStreak, XpEvent

LESSON_XP = 10
SCENARIO_XP = 5
DAILY_CAP = {"quiz": 30, "trainer": 30}
LEVEL_STEP_XP = 25
FREEZE_EVERY_DAYS = 7
MAX_FREEZES = 2


def lesson_xp(score_pct: int | None) -> int:
    return LESSON_XP + max(min(score_pct or 0, 100), 0) // 10


def level_threshold(level: int) -> int:
    return LEVEL_STEP_XP * level * (level - 1)


def level_for(xp_total: int) -> int:
    level = max(1, int((1 + math.sqrt(1 + 4 * xp_total / LEVEL_STEP_XP)) / 2))
    while level_threshold(level + 1) <= xp_total:  # поправка на погрешность sqrt у точных порогов
        level += 1
    while level > 1 and level_threshold(level) > xp_total:
        level -= 1
    return level


# ---------- серия: чистые функции ----------


def compute_streak(active: set[date], today: date, frozen: Iterable[date] = ()) -> int:
    frozen = set(frozen)
    day = today if today in active else today - timedelta(days=1)
    streak = 0
    while day in active or day in frozen:
        streak += day in active
        day -= timedelta(days=1)
    return streak


def best_streak(active: set[date], frozen: Iterable[date] = ()) -> int:
    held = sorted(active | set(frozen))
    best = run = 0
    prev: date | None = None
    for day in held:
        run = run if prev is not None and day - prev == timedelta(days=1) else 0
        run += day in active
        best, prev = max(best, run), day
    return best


def freezes_to_use(active: set[date], frozen: set[date], available: int, today: date) -> list[date]:
    """Пропущенные дни строго до today, если заморозок хватает на весь пропуск; иначе — ни одного."""
    past = [d for d in active | frozen if d < today]
    if not past or available <= 0:
        return []
    last = max(past)
    gap = [last + timedelta(days=i) for i in range(1, (today - last).days)]
    return gap if 0 < len(gap) <= available else []


# ---------- база ----------


def local_day(user: UserAccount, ts: datetime) -> date:
    return ts.astimezone(ZoneInfo(user.timezone)).date()


def day_bounds(user: UserAccount, day: date) -> tuple[datetime, datetime]:
    tz = ZoneInfo(user.timezone)
    return datetime.combine(day, time.min, tzinfo=tz), datetime.combine(day + timedelta(days=1), time.min, tzinfo=tz)


def active_days(db: Session, user: UserAccount) -> set[date]:
    day = cast(func.timezone(user.timezone, LearningEvent.client_ts), Date)
    return set(db.scalars(select(day).where(LearningEvent.user_id == user.id).distinct()))


def award(db: Session, user: UserAccount, source: str, source_id: str, amount: int, at: datetime) -> int:
    """Пишет XP; повтор (тот же source и source_id) молча пропускается. Возвращает начисленное."""
    if amount <= 0:
        return 0
    stmt = insert(XpEvent).values(user_id=user.id, source=source, source_id=source_id, amount=amount, created_at=at)
    done = db.execute(stmt.on_conflict_do_nothing(index_elements=["user_id", "source", "source_id"]).returning(XpEvent.id)).scalar()
    return amount if done is not None else 0


def award_capped(db: Session, user: UserAccount, source: str, source_id: str, amount: int, at: datetime) -> int:
    """XP с дневным лимитом по источнику; день — по часовому поясу пользователя и времени события."""
    start, end = day_bounds(user, local_day(user, at))
    used = db.scalar(
        select(func.coalesce(func.sum(XpEvent.amount), 0))
        .where(XpEvent.user_id == user.id, XpEvent.source == source, XpEvent.created_at >= start, XpEvent.created_at < end)
    ) or 0
    return award(db, user, source, source_id, min(amount, max(DAILY_CAP[source] - used, 0)), at)


def streak_state(db: Session, user: UserAccount) -> UserStreak:
    db.execute(insert(UserStreak).values(user_id=user.id, freezes_left=0).on_conflict_do_nothing())
    return db.scalars(select(UserStreak).where(UserStreak.user_id == user.id).with_for_update().execution_options(populate_existing=True)).one()


def settle_streak(db: Session, user: UserAccount, now: datetime) -> tuple[UserStreak, set[date], set[date]]:
    """Закрывает пропуски заморозками и выдаёт заморозку за 7/14/21… дней (не больше одной в день).
    Возвращает (состояние, активные дни, замороженные дни)."""
    db.flush()
    state = streak_state(db, user)
    today = local_day(user, now)
    active = active_days(db, user)
    frozen = set(db.scalars(select(StreakFreeze.day).where(StreakFreeze.user_id == user.id)))
    use = freezes_to_use(active, frozen, state.freezes_left, today)
    if use:
        db.execute(insert(StreakFreeze).values([{"user_id": user.id, "day": d} for d in use]).on_conflict_do_nothing())
        state.freezes_left -= len(use)
        frozen |= set(use)
    streak = compute_streak(active, today, frozen)
    if today in active and streak > 0 and streak % FREEZE_EVERY_DAYS == 0 and state.freeze_awarded_on != today:
        state.freeze_awarded_on = today
        state.freezes_left = min(state.freezes_left + 1, MAX_FREEZES)
    return state, active, frozen
