"""Примеры запросов и ответов для потока B: docs/api/examples/*.json.

Источник — этот файл; JSON в docs генерируется (UPDATE_GOLDEN=1). Каждый пример проходит модель контракта,
а контент внутри примеров берётся из content/, поэтому совпадает с тем, что отдаст API после A1.4.
"""

import json
import os
from pathlib import Path
from typing import Any

import pytest
from pydantic import BaseModel

from app.schemas.auth import AuthResponse
from app.schemas.common import ErrorResponse
from app.schemas.content import I18nResponse, LessonResponse, Manifest, ScenarioResponse, TrackDetail
from app.schemas.me import Goals, User
from app.schemas.progress import CardsDue, ProgressSummary
from app.schemas.sync import SyncRequest, SyncResponse

from .conftest import REPO

OUT = REPO / "docs" / "api" / "examples"
CONTENT = REPO / "content"


def load(rel: str) -> Any:
    return json.loads((CONTENT / rel).read_text(encoding="utf-8"))


USER = {
    "id": 1042, "display_name": "Аня", "email": "anya@example.com", "phone": None, "avatar_url": None,
    "locale": "ru", "timezone": "Asia/Tashkent", "is_guest": False, "identities": ["email"],
    "created_at": "2026-12-18T09:30:00Z",
}
LESSON = load("lessons/arp-basics.json")
TRACK = load("tracks/basics.json")
TS = "2026-12-18T10:0{}:00+05:00"


def lesson_summary(lesson_id: str, module: dict[str, Any]) -> dict[str, Any]:
    """Как в GET /v1/tracks/{id}: is_free урока — своё или как у модуля."""
    x = load(f"lessons/{lesson_id}.json")
    return {"id": lesson_id, "title_key": x["title_key"], "est_minutes": x["est_minutes"],
            "is_free": x.get("is_free", module["is_free"]), "objectives": x["objectives"]}


def eid(n: int) -> str:
    return f"7f0c6a1e-2b3d-4e5f-8a9b-00000000000{n}"


def ev(n: int, type_: str, payload: dict[str, Any]) -> dict[str, Any]:
    return {"client_event_id": eid(n), "client_ts": TS.format(n), "type": type_, "payload": payload}


EXAMPLES: dict[str, tuple[type[BaseModel], Any]] = {
    "auth-response": (AuthResponse, {
        "tokens": {"token_type": "Bearer", "access_token": "cva_Xb3…", "access_expires_in_s": 900,
                   "refresh_token": "cvr_9kQ…", "refresh_expires_in_s": 15552000},
        "user": USER, "created": True, "merged_guest": True,
    }),
    "me": (User, USER),
    "goals": (Goals, {"goal": "ccna", "track": "basics", "exam_date": "2027-06-01", "daily_minutes": 15, "level_estimate": 35}),
    "manifest": (Manifest, {
        "content_version": "3", "published_at": "2026-12-18T08:00:00Z",
        "tracks": [{"id": "basics", "version": 1}], "lessons": [{"id": "arp-basics", "version": 1}],
        "scenarios": [{"id": "ping-via-router", "version": 1}],
        "questions": [{"id": p.stem, "version": 1} for p in sorted((CONTENT / "questions").rglob("*.json"))],
        "decks": [{"id": "basics-arp", "version": 1}], "glossary_version": 1, "i18n": {"ru": 1},
    }),
    "track-detail": (TrackDetail, {
        "track": TRACK,
        # Все уроки трека: test_content сверяет пример с ответом API на настоящем контенте.
        "lessons": {lid: lesson_summary(lid, m) for m in TRACK["modules"] for lid in m["lessons"]},
        "version": 1,
    }),
    "lesson": (LessonResponse, {"lesson": LESSON, "version": 1}),
    "scenario": (ScenarioResponse, {
        "meta": load("scenarios/ping-via-router/meta.json"),
        "topology": load("scenarios/ping-via-router/topology.json"),
        "scenario": load("scenarios/ping-via-router/scenario.json"),
        "version": 1,
    }),
    "i18n-since": (I18nResponse, {
        "locale": "ru", "version": 4, "full": False,
        "strings": {"les.arp-basics.title": load("i18n/ru/lessons.json")["les.arp-basics.title"]},
        "removed": ["les.arp-basics.old-note"],
    }),
    "sync-request": (SyncRequest, {"events": [
        ev(1, "lesson.progress", {"lesson": "arp-basics", "version": 1, "block": 4}),
        ev(2, "quiz.answer", {"question": "arp-request-destination", "context": "lesson", "context_id": "arp-basics",
                              "answer": "a", "correct": True, "time_ms": 5400}),
        ev(3, "quiz.answer", {"question": "arp-request-fields", "context": "lesson", "context_id": "arp-basics",
                              "answer": [["1", "a"], ["2", "c"]], "correct": False, "time_ms": 21000}),
        ev(4, "lesson.complete", {"lesson": "arp-basics", "version": 1, "score_pct": 80}),
        ev(5, "scenario.view", {"scenario": "ping-via-router", "completed": True}),
        ev(6, "trainer.session", {"skill": "ipv4_network", "mode": "sprint", "correct": 14, "total": 16, "duration_s": 60}),
        ev(7, "card.review", {"card": "arp-purpose", "rating": 3}),
        ev(8, "lab.finished", {"lab": "vlan-basics"}),
    ]}),
    "sync-response": (SyncResponse, {
        # событие 1 уже приходило раньше (повтор после обрыва связи), 8 — тип новее сервера
        "accepted": [eid(n) for n in range(2, 8)], "duplicates": [eid(1)],
        "rejected": [{"client_event_id": eid(8), "code": "unknown_type",
                      "message": "Тип события lab.finished неизвестен серверу"}],
        "server_time": "2026-12-18T05:09:01Z",
        "progress": {
            "xp_total": 145, "xp_today": 37, "level": 2, "next_level_at": 150,
            "streak": {"current": 3, "best": 8, "last_active_date": "2026-12-18", "freezes_left": 1, "active_today": True},
            "lessons": {"arp-basics": {"status": "completed", "version": 1, "last_block": 11, "score_pct": 80,
                                       "updated_at": "2026-12-18T05:04:00Z"}},
            "scenarios": {"ping-via-router": {"completed": True, "views": 2}},
            "trainers": {"ipv4_network": {"attempts": 16, "correct": 14, "avg_ms": 3750, "best_sprint": 14}},
            "objectives": {"basics:2.1": 0.6, "basics:2.2": 0.4},
        },
    }),
    "cards-due": (CardsDue, {"due": [
        {"card": "arp-purpose", "state": "review", "due_at": "2026-12-18T00:00:00Z", "stability": 4.2,
         "difficulty": 5.1, "lapses": 0, "last_review_at": "2026-12-14T09:00:00Z"},
        {"card": "arp-request-broadcast", "state": "new", "due_at": None, "stability": None,
         "difficulty": None, "lapses": 0, "last_review_at": None},
    ], "new_available": 10}),
    "error-validation": (ErrorResponse, {"error": {"code": "validation_error", "message": "Запрос не прошёл проверку",
                                                  "details": {"errors": [{"loc": ["body", "password"], "msg": "String should have at least 8 characters", "type": "string_too_short"}]}}}),
}
EXAMPLES["progress"] = (ProgressSummary, EXAMPLES["sync-response"][1]["progress"])


def render(data: Any) -> str:
    return json.dumps(data, ensure_ascii=False, indent=2) + "\n"


@pytest.mark.parametrize("name", list(EXAMPLES))
def test_example_matches_contract(name: str) -> None:
    model, data = EXAMPLES[name]
    model.model_validate(data)
    path = OUT / f"{name}.json"
    if os.environ.get("UPDATE_GOLDEN") == "1":
        OUT.mkdir(parents=True, exist_ok=True)
        path.write_text(render(data), encoding="utf-8")
    assert path.exists() and path.read_text(encoding="utf-8") == render(data), f"устарел {path.name}: UPDATE_GOLDEN=1 pytest"


def test_no_stale_example_files() -> None:
    assert {p.stem for p in OUT.glob("*.json")} == set(EXAMPLES)


def test_examples_reference_existing_content() -> None:
    ids = {p.stem for p in Path(CONTENT / "questions").rglob("*.json")}
    deck_cards = {c["id"] for c in load("cards/basics-arp.json")["cards"]}
    for e in EXAMPLES["sync-request"][1]["events"]:
        p = e["payload"]
        if "question" in p:
            assert p["question"] in ids
        if "card" in p:
            assert p["card"] in deck_cards
    for c in EXAMPLES["cards-due"][1]["due"]:
        assert c["card"] in deck_cards
