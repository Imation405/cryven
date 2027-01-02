"""Синхронизация событий, прогресс, XP и серии на тестовой базе (A1.6)."""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import security
from app.models import LearningEvent, XpEvent

from .conftest import DEVICE, bearer, needs_db, new_guest
from .test_content import apply as import_content
from .test_content import raw

pytestmark = needs_db
NOW = datetime(2026, 12, 18, 12, 0, tzinfo=UTC)


@pytest.fixture
def clock(monkeypatch: pytest.MonkeyPatch) -> list[datetime]:
    """Часы сервера: clock[0] — «сейчас», тест двигает его."""
    t = [NOW]
    monkeypatch.setattr(security, "now", lambda: t[0])
    return t


@pytest.fixture
def user(api: TestClient, db: Session, clock: list[datetime]) -> TestClient:
    import_content(db, raw())
    tokens = new_guest(api)
    api.headers.update(bearer(tokens))
    REFRESH[id(api)] = tokens["refresh_token"]
    api.patch("/v1/me", json={"timezone": "UTC"})
    return api


REFRESH: dict[int, str] = {}


def move(c: TestClient, clock: list[datetime], to: datetime) -> None:
    """Сдвинуть часы сервера; access-токен живёт 15 минут, поэтому обновляем пару, как сделал бы клиент."""
    clock[0] = to
    r = c.post("/v1/auth/refresh", json={"refresh_token": REFRESH[id(c)]})
    assert r.status_code == 200, r.text
    REFRESH[id(c)] = r.json()["refresh_token"]
    c.headers.update(bearer(r.json()))


def ev(type_: str, payload: dict[str, Any], at: datetime = NOW, eid: str | None = None) -> dict[str, Any]:
    return {"client_event_id": eid or str(uuid.uuid4()), "client_ts": at.isoformat(), "type": type_, "payload": payload}


def sync(c: TestClient, *events: dict[str, Any]) -> dict[str, Any]:
    r = c.post("/v1/sync/events", json={"events": list(events)})
    assert r.status_code == 200, r.text
    return r.json()


def lesson_done(at: datetime = NOW, score: int | None = 80) -> dict[str, Any]:
    return ev("lesson.complete", {"lesson": "l1", "version": 1, "score_pct": score}, at)


def test_sync_applies_every_event_type(user: TestClient) -> None:
    batch = [
        ev("lesson.progress", {"lesson": "l1", "version": 1, "block": 1}, NOW - timedelta(minutes=9)),
        lesson_done(NOW - timedelta(minutes=8)),
        ev("scenario.view", {"scenario": "s1", "completed": True}),
        ev("quiz.answer", {"question": "q2", "context": "test", "answer": "a", "correct": True, "time_ms": 3000}),
        ev("quiz.answer", {"question": "q1", "context": "lesson", "context_id": "l1", "answer": [["1", "a"]], "correct": True, "time_ms": 4000}),
        ev("trainer.session", {"skill": "ipv4_network", "mode": "sprint", "correct": 5, "total": 6, "duration_s": 60}),
        ev("card.review", {"card": "c1", "rating": 3}),
    ]
    r = sync(user, *batch)
    assert (len(r["accepted"]), r["duplicates"], r["rejected"]) == (7, [], [])
    p = r["progress"]
    assert p["xp_total"] == 18 + 5 + 1 + 5 + 3  # урок 10+80/10, сценарий, ответ в тесте (в уроке — 0), тренажёр, новая карточка
    assert (p["xp_today"], p["level"], p["next_level_at"]) == (32, 1, 50)
    assert p["lessons"]["l1"]["status"] == "completed" and p["lessons"]["l1"]["score_pct"] == 80
    assert p["scenarios"] == {"s1": {"completed": True, "views": 1}}
    assert p["trainers"] == {"ipv4_network": {"attempts": 6, "correct": 5, "avg_ms": 10000, "best_sprint": 5}}
    assert p["objectives"] == {"t1:1": 1.0}
    assert p["streak"] == {"current": 1, "best": 1, "last_active_date": "2026-12-18", "freezes_left": 0, "active_today": True}
    assert user.get("/v1/progress").json() == p


def test_resend_is_idempotent(user: TestClient, db: Session) -> None:
    batch = [lesson_done(), ev("scenario.view", {"scenario": "s1", "completed": False})]
    first = sync(user, *batch)
    again = sync(user, *batch, batch[0])  # и повтор внутри пачки
    assert again["accepted"] == [] and sorted(again["duplicates"]) == sorted([batch[0]["client_event_id"]] * 2 + [batch[1]["client_event_id"]])
    assert again["progress"] == first["progress"]
    assert db.scalar(select(func.count()).select_from(LearningEvent)) == 2


def test_duplicate_inside_fresh_batch_and_view_counting(user: TestClient) -> None:
    view = ev("scenario.view", {"scenario": "s1", "completed": False})
    r = sync(user, view, view, ev("scenario.view", {"scenario": "s1", "completed": True}))
    assert (len(r["accepted"]), r["duplicates"]) == (2, [view["client_event_id"]])
    assert r["progress"]["scenarios"]["s1"] == {"completed": True, "views": 2}
    r = sync(user, ev("scenario.view", {"scenario": "s1", "completed": False}))
    assert r["progress"]["scenarios"]["s1"] == {"completed": True, "views": 3}  # «досмотрен» не сбрасывается


@pytest.mark.parametrize(
    ("event", "code"),
    [
        (ev("lab.finished", {"lab": "x"}), "unknown_type"),
        (lesson_done(NOW + timedelta(minutes=6)), "future_timestamp"),
        (ev("lesson.progress", {"lesson": "l2", "version": 1, "block": 0}), "unknown_content"),  # черновик
        (ev("lesson.complete", {"lesson": "l1", "version": 2}), "unknown_version"),
        (ev("quiz.answer", {"question": "zz", "context": "test", "answer": "a", "correct": True, "time_ms": 1}), "unknown_content"),
        (ev("scenario.view", {"scenario": "zz", "completed": True}), "unknown_content"),
        (ev("trainer.session", {"skill": "ipv6_expand", "mode": "practice", "correct": 1, "total": 1, "duration_s": 5}), "unknown_content"),
        (ev("card.review", {"card": "zz", "rating": 1}), "unknown_content"),
    ],
)
def test_rejected_one_by_one(user: TestClient, event: dict[str, Any], code: str) -> None:
    good = lesson_done()
    r = sync(user, event, good)
    assert r["accepted"] == [good["client_event_id"]]
    assert [(x["client_event_id"], x["code"]) for x in r["rejected"]] == [(event["client_event_id"], code)]


def test_small_clock_skew_is_accepted(user: TestClient) -> None:
    assert len(sync(user, lesson_done(NOW + timedelta(minutes=4)))["accepted"]) == 1


def test_last_write_by_event_time(user: TestClient) -> None:
    t = NOW - timedelta(hours=1)
    sync(user, ev("lesson.progress", {"lesson": "l1", "version": 1, "block": 5}, t + timedelta(minutes=10)))
    p = sync(user, ev("lesson.progress", {"lesson": "l1", "version": 1, "block": 2}, t))["progress"]  # пришло позже, но старее
    assert p["lessons"]["l1"]["last_block"] == 5
    sync(user, lesson_done(t + timedelta(minutes=20), score=50))
    p = sync(user, ev("lesson.progress", {"lesson": "l1", "version": 1, "block": 1}, t + timedelta(minutes=30)))["progress"]
    assert (p["lessons"]["l1"]["status"], p["lessons"]["l1"]["last_block"]) == ("completed", 1)  # завершённый не «раззавершается»
    p = sync(user, lesson_done(t + timedelta(minutes=40), score=90))["progress"]
    assert p["lessons"]["l1"]["score_pct"] == 90
    assert p["xp_total"] == 15  # XP за урок — один раз (по первому завершению: 10 + 50/10)


def test_daily_caps(user: TestClient, clock: list[datetime]) -> None:
    def trainer(correct: int, at: datetime = NOW) -> dict[str, Any]:
        return ev("trainer.session", {"skill": "vlsm", "mode": "practice", "correct": correct, "total": correct, "duration_s": 30}, at)

    assert sync(user, trainer(25), trainer(10))["progress"]["xp_total"] == 30
    move(user, clock, NOW + timedelta(days=1))
    p = sync(user, trainer(4, clock[0]))["progress"]
    assert (p["xp_total"], p["xp_today"]) == (34, 4)
    quiz = [ev("quiz.answer", {"question": "q1", "context": "daily", "answer": "a", "correct": True, "time_ms": 1}, clock[0]) for _ in range(35)]
    assert sync(user, *quiz)["progress"]["xp_today"] == 4 + 30


def test_streak_freeze_earned_and_spent(user: TestClient, clock: list[datetime]) -> None:
    week = [lesson_done(NOW - timedelta(days=d)) for d in range(6, -1, -1)]
    s = sync(user, *week)["progress"]["streak"]
    assert (s["current"], s["freezes_left"]) == (7, 1)  # 7 дней — заморозка
    move(user, clock, NOW + timedelta(days=2))  # день пропущен
    s = sync(user, ev("scenario.view", {"scenario": "s1", "completed": False}, clock[0]))["progress"]["streak"]
    assert (s["current"], s["best"], s["freezes_left"]) == (8, 8, 0)  # пропуск закрыт, длину не увеличил
    move(user, clock, NOW + timedelta(days=5))  # пропуск 2 дня, заморозок нет — серия сначала
    s = sync(user, ev("scenario.view", {"scenario": "s1", "completed": False}, clock[0]))["progress"]["streak"]
    assert (s["current"], s["best"]) == (1, 8)


def test_streak_not_broken_before_day_ends(user: TestClient, clock: list[datetime]) -> None:
    sync(user, lesson_done())
    move(user, clock, NOW + timedelta(days=1))
    s = user.get("/v1/progress").json()["streak"]
    assert (s["current"], s["active_today"]) == (1, False)  # сегодня ещё можно успеть


def test_day_is_users_local_day(user: TestClient, clock: list[datetime]) -> None:
    user.patch("/v1/me", json={"timezone": "Asia/Tashkent"})  # UTC+5
    move(user, clock, datetime(2026, 12, 18, 20, 0, tzinfo=UTC))  # у пользователя 19 декабря, 01:00
    p = sync(
        user,
        ev("scenario.view", {"scenario": "s1", "completed": True}, datetime(2026, 12, 18, 18, 30, tzinfo=UTC)),  # 18-го, 23:30
        ev("trainer.session", {"skill": "vlsm", "mode": "practice", "correct": 3, "total": 3, "duration_s": 9},
           datetime(2026, 12, 18, 19, 30, tzinfo=UTC)),  # 19-го, 00:30
    )["progress"]
    assert (p["xp_today"], p["streak"]["current"], p["streak"]["last_active_date"], p["streak"]["active_today"]) == (3, 2, "2026-12-19", True)


def test_batch_is_applied_in_event_time_order(user: TestClient) -> None:
    later, earlier = lesson_done(NOW, score=90), lesson_done(NOW - timedelta(hours=1), score=50)
    p = sync(user, later, earlier)["progress"]  # в пачке позднее событие стоит первым
    assert (p["xp_total"], p["lessons"]["l1"]["score_pct"]) == (15, 90)  # XP — по первому завершению, балл — по последнему


def test_new_user_progress(user: TestClient) -> None:
    p = user.get("/v1/progress").json()
    assert (p["xp_total"], p["level"], p["lessons"], p["trainers"], p["objectives"]) == (0, 1, {}, {}, {"t1:1": 0.0})
    assert p["streak"] == {"current": 0, "best": 0, "last_active_date": None, "freezes_left": 0, "active_today": False}


def test_guest_progress_moves_into_account(user: TestClient, db: Session) -> None:
    guest_headers = dict(user.headers)
    shared = lesson_done(NOW - timedelta(days=1))
    sync(user, shared, ev("trainer.session", {"skill": "vlsm", "mode": "practice", "correct": 3, "total": 4, "duration_s": 20}))
    del user.headers["Authorization"]
    owner = user.post("/v1/auth/email/register", json={"email": "o@example.com", "password": "secret-pass-1", "device": DEVICE}).json()
    sync_owner = TestClient(user.app, headers=bearer(owner["tokens"]))
    sync(sync_owner, shared, ev("scenario.view", {"scenario": "s1", "completed": True}))  # тот же урок уже есть у аккаунта
    r = user.post("/v1/auth/email/login", json={"email": "o@example.com", "password": "secret-pass-1", "device": DEVICE}, headers=guest_headers)
    assert r.json()["merged_guest"] is True
    p = TestClient(user.app, headers=bearer(r.json()["tokens"])).get("/v1/progress").json()
    assert p["xp_total"] == 18 + 5 + 3  # урок не задвоился, тренажёр гостя перенесён
    assert p["trainers"]["vlsm"]["correct"] == 3 and p["streak"]["best"] == 2
    guest_id = db.scalar(select(LearningEvent.user_id).where(LearningEvent.payload["skill"].astext == "vlsm"))
    assert guest_id == owner["user"]["id"]


def test_guest_upgrade_keeps_progress(user: TestClient) -> None:
    sync(user, lesson_done())
    r = user.post("/v1/auth/email/register", json={"email": "g@example.com", "password": "secret-pass-1", "device": DEVICE})
    p = TestClient(user.app, headers=bearer(r.json()["tokens"])).get("/v1/progress").json()
    assert p["xp_total"] == 18


def test_delete_account_removes_progress(user: TestClient, db: Session) -> None:
    sync(user, lesson_done())
    assert user.delete("/v1/me").status_code == 204
    assert db.scalar(select(func.count()).select_from(LearningEvent)) == 0
    assert db.scalar(select(func.count()).select_from(XpEvent)) == 0


def test_sync_needs_token_and_content(api: TestClient) -> None:
    assert api.post("/v1/sync/events", json={"events": []}).status_code == 401
    t = new_guest(api)
    r = api.post("/v1/sync/events", json={"events": []}, headers=bearer(t))
    assert (r.status_code, r.json()["error"]["code"]) == (503, "content_unavailable")
