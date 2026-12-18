"""Карточки FSRS через синхронизацию и очередь /v1/cards/due (A1.7)."""

from datetime import datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import fsrs
from app.models import CardProgress

from .conftest import bearer, needs_db, new_guest
from .test_content import apply as import_content
from .test_content import raw
from .test_progress import NOW, clock, ev, lesson_done, move, sync, user  # noqa: F401 — фикстуры

pytestmark = needs_db


def review(card: str, rating: int, at: datetime = NOW) -> dict[str, Any]:
    return ev("card.review", {"card": card, "rating": rating}, at)


def due(c: TestClient, limit: int = 50) -> dict[str, Any]:
    r = c.get(f"/v1/cards/due?limit={limit}")
    assert r.status_code == 200, r.text
    return r.json()


def test_cards_open_after_lesson(user: TestClient) -> None:
    assert due(user) == {"due": [], "new_available": 0}
    sync(user, ev("lesson.progress", {"lesson": "l1", "version": 1, "block": 2}))
    assert due(user) == {"due": [], "new_available": 0}  # урок начат, но не пройден
    sync(user, lesson_done())
    q = due(user)
    assert q["new_available"] == 1
    assert q["due"] == [{"card": "c1", "state": "new", "due_at": None, "stability": None, "difficulty": None, "lapses": 0, "last_review_at": None}]


def test_review_schedules_and_awards_xp_only_when_due(user: TestClient, clock: list[datetime]) -> None:
    sync(user, lesson_done())
    xp0 = user.get("/v1/progress").json()["xp_total"]
    p = sync(user, review("c1", fsrs.GOOD))["progress"]
    assert p["xp_total"] == xp0 + 3  # новая карточка, «Хорошо»
    assert due(user) == {"due": [], "new_available": 0}
    p = sync(user, review("c1", fsrs.EASY, NOW + timedelta(minutes=5)))["progress"]
    assert p["xp_total"] == xp0 + 3  # ещё не пора — XP нет
    move(user, clock, NOW + timedelta(days=40))
    q = due(user)["due"]
    assert [(c["card"], c["state"]) for c in q] == [("c1", "review")]
    assert sync(user, review("c1", fsrs.AGAIN, clock[0]))["progress"]["xp_total"] == xp0 + 3 + 1
    q = due(user)["due"]
    assert q == []  # «Снова» — через 10 минут
    move(user, clock, clock[0] + timedelta(minutes=11))
    c = due(user)["due"][0]
    assert (c["state"], c["lapses"]) == ("relearning", 1)


def test_late_review_is_inserted_into_history(user: TestClient, db: Session) -> None:
    t1, t2, t3 = NOW - timedelta(days=10), NOW - timedelta(days=6), NOW - timedelta(days=1)
    sync(user, review("c1", fsrs.GOOD, t1), review("c1", fsrs.GOOD, t3))
    sync(user, review("c1", fsrs.HARD, t2))  # пришла последней, но была между ними
    expected = fsrs.CardState()
    for rating, at in ((fsrs.GOOD, t1), (fsrs.HARD, t2), (fsrs.GOOD, t3)):
        expected = fsrs.review(expected, rating, at)
    row = db.scalars(select(CardProgress)).one()
    assert (row.stability, row.difficulty, row.reps, row.due_at) == (pytest.approx(expected.stability), pytest.approx(expected.difficulty), 3, expected.due)


def test_new_cards_daily_limit(api: TestClient, db: Session, clock: list[datetime]) -> None:  # noqa: F811
    data = raw()
    cards = [f"c{i}" for i in range(1, 26)]
    data["decks"][0]["cards"] = [{"id": c, "front_key": f"c.{c}.front", "back_key": f"c.{c}.back"} for c in cards]
    data["lessons"][0]["blocks"][2]["cards"] = cards
    import_content(db, data)
    api.headers.update(bearer(new_guest(api)))
    sync(api, lesson_done())
    q = due(api)
    assert q["new_available"] == 20 and [c["card"] for c in q["due"]] == cards[:20]
    assert len(due(api, limit=5)["due"]) == 5
    sync(api, *[review(c, fsrs.AGAIN, NOW - timedelta(hours=1)) for c in cards[:5]])
    assert due(api)["new_available"] == 15
    q = due(api, limit=3)["due"]
    assert [(c["card"], c["state"]) for c in q] == [(c, "learning") for c in cards[:3]]  # сначала просроченные, и не больше limit


@pytest.mark.parametrize("limit", ["0", "201", "x"])
def test_due_limit_validation(user: TestClient, limit: str) -> None:
    assert user.get(f"/v1/cards/due?limit={limit}").status_code == 422


def test_unpublished_deck_hides_cards(user: TestClient, db: Session) -> None:
    sync(user, lesson_done(), review("c1", fsrs.AGAIN, NOW - timedelta(hours=1)))
    assert [c["card"] for c in due(user)["due"]] == ["c1"]
    data = raw()
    data["decks"] = []
    data["lessons"][0]["blocks"] = data["lessons"][0]["blocks"][:2]  # без блока карточек — иначе импорт отменится
    import_content(db, data)
    assert due(user) == {"due": [], "new_available": 0}
