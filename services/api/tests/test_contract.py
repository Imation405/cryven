"""Контракт v1: openapi.json совпадает с кодом, формат ошибок, разбор событий синхронизации."""

import json
import os
import re
import uuid
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.openapi_export import TARGET, render
from app.schemas.sync import CardReviewEvent, SyncRequest, UnknownEvent

from .conftest import REPO

SPEC = app.openapi()
OPERATIONS = [(m.upper(), p, op) for p, ops in SPEC["paths"].items() for m, op in ops.items()]
AUTH = {"Authorization": "Bearer test"}
DEVICE = {"platform": "android", "app_version": "0.1.0"}


def event(type_: str, payload: dict[str, Any]) -> dict[str, Any]:
    return {"client_event_id": str(uuid.uuid4()), "client_ts": "2026-12-18T10:00:00Z", "type": type_, "payload": payload}


# Корректный запрос для каждого метода: тело проходит проверку, поэтому ответ — 501, а не 422.
SAMPLES: dict[tuple[str, str], tuple[str, dict[str, Any] | None]] = {
    ("POST", "/v1/auth/guest"): ("/v1/auth/guest", {"device": DEVICE}),
    ("POST", "/v1/auth/email/register"): ("/v1/auth/email/register", {"email": "a@example.com", "password": "12345678", "device": DEVICE}),
    ("POST", "/v1/auth/email/login"): ("/v1/auth/email/login", {"email": "a@example.com", "password": "12345678", "device": DEVICE}),
    ("POST", "/v1/auth/phone/otp"): ("/v1/auth/phone/otp", {"phone": "+998901234567"}),
    ("POST", "/v1/auth/phone/verify"): ("/v1/auth/phone/verify", {"phone": "+998901234567", "code": "1234", "device": DEVICE}),
    ("POST", "/v1/auth/oauth/{provider}"): ("/v1/auth/oauth/google", {"id_token": "x", "device": DEVICE}),
    ("POST", "/v1/auth/refresh"): ("/v1/auth/refresh", {"refresh_token": "x"}),
    ("POST", "/v1/auth/logout"): ("/v1/auth/logout", {"refresh_token": "x"}),
    ("GET", "/v1/me"): ("/v1/me", None),
    ("PATCH", "/v1/me"): ("/v1/me", {"display_name": "Аня"}),
    ("DELETE", "/v1/me"): ("/v1/me", None),
    ("GET", "/v1/me/goals"): ("/v1/me/goals", None),
    ("PUT", "/v1/me/goals"): ("/v1/me/goals", {"goal": "ccna", "track": "basics", "daily_minutes": 15}),
    ("GET", "/v1/content/manifest"): ("/v1/content/manifest", None),
    ("GET", "/v1/content/bundle"): ("/v1/content/bundle", None),
    ("GET", "/v1/tracks"): ("/v1/tracks", None),
    ("GET", "/v1/tracks/{track_id}"): ("/v1/tracks/basics", None),
    ("GET", "/v1/lessons/{lesson_id}"): ("/v1/lessons/arp-basics", None),
    ("GET", "/v1/scenarios/{scenario_id}"): ("/v1/scenarios/ping-via-router", None),
    ("GET", "/v1/i18n/{locale}"): ("/v1/i18n/ru?since=3", None),
    ("POST", "/v1/sync/events"): ("/v1/sync/events", {"events": [event("lesson.complete", {"lesson": "arp-basics", "version": 1})]}),
    ("GET", "/v1/progress"): ("/v1/progress", None),
    ("GET", "/v1/cards/due"): ("/v1/cards/due?limit=20", None),
}


def test_openapi_json_is_up_to_date() -> None:
    if os.environ.get("UPDATE_GOLDEN") == "1":
        TARGET.parent.mkdir(parents=True, exist_ok=True)
        TARGET.write_text(render(), encoding="utf-8")
    assert TARGET.exists(), "нет docs/api/openapi.json: python -m app.openapi_export"
    assert TARGET.read_text(encoding="utf-8") == render(), "openapi.json устарел: python -m app.openapi_export"


def test_no_orphan_schemas() -> None:
    text = json.dumps(SPEC)
    orphans = [n for n in SPEC["components"]["schemas"] if f'"#/components/schemas/{n}"' not in text]
    assert orphans == []
    assert "UnknownEvent" not in SPEC["components"]["schemas"]  # служебная модель сервера, не часть контракта


def test_every_planned_operation_has_task_and_sample() -> None:
    planned = {(m, p) for m, p, op in OPERATIONS if op.get("x-status") == "planned"}
    assert planned == set(SAMPLES), "добавьте пример запроса в SAMPLES"
    for m, p, op in OPERATIONS:
        if (m, p) in planned:
            assert re.fullmatch(r"A\d+\.\d+", op["x-task"]), (m, p)


@pytest.mark.parametrize("key", list(SAMPLES), ids=lambda k: f"{k[0]} {k[1]}")
def test_planned_operation_answers_501(client: TestClient, key: tuple[str, str]) -> None:
    method, _ = key
    url, body = SAMPLES[key]
    r = client.request(method, url, json=body, headers=AUTH)
    assert r.status_code == 501, r.text
    assert r.json()["error"]["code"] == "not_implemented"
    op = SPEC["paths"][key[1]][method.lower()]
    assert op["x-task"] in r.json()["error"]["message"]


def test_errors_use_one_format() -> None:
    assert "HTTPValidationError" not in SPEC["components"]["schemas"]
    for m, p, op in OPERATIONS:
        for status, resp in op["responses"].items():
            if status.startswith(("4", "5")) and p != "/v1/health":
                ref = resp["content"]["application/json"]["schema"]["$ref"]
                assert ref.endswith("/ErrorResponse"), (m, p, status)


def test_validation_error_format(client: TestClient) -> None:
    r = client.post("/v1/auth/email/register", json={"email": "a@example.com", "password": "short", "device": DEVICE})
    assert r.status_code == 422
    err = r.json()["error"]
    assert err["code"] == "validation_error"
    assert ["body", "password"] in [e["loc"] for e in err["details"]["errors"]]


def test_unknown_fields_are_rejected(client: TestClient) -> None:
    r = client.post("/v1/auth/guest", json={"device": DEVICE, "devise": DEVICE})
    assert r.status_code == 422


@pytest.mark.parametrize(
    ("url", "code", "status"),
    [("/v1/nope", "not_found", 404), ("/v1/tracks/Bad_Slug", "validation_error", 422)],
)
def test_not_found_and_bad_path(client: TestClient, url: str, code: str, status: int) -> None:
    r = client.get(url, headers=AUTH)
    assert (r.status_code, r.json()["error"]["code"]) == (status, code)


def test_method_not_allowed(client: TestClient) -> None:
    r = client.delete("/v1/tracks")
    assert (r.status_code, r.json()["error"]["code"]) == (405, "method_not_allowed")


def test_sync_known_and_unknown_events() -> None:
    req = SyncRequest.model_validate(
        {"events": [event("card.review", {"card": "arp-what", "rating": 3}), event("lab.finished", {"lab": "x"})]}
    )
    known, unknown = req.events
    assert isinstance(known, CardReviewEvent) and known.payload.rating == 3
    assert isinstance(unknown, UnknownEvent) and unknown.type == "lab.finished"


def test_sync_unknown_type_is_not_a_validation_error(client: TestClient) -> None:
    # Неизвестный тип отклоняется поштучно в ответе (A1.6), а не ошибкой 422 на весь пакет.
    r = client.post("/v1/sync/events", json={"events": [event("future.thing", {"a": 1})]}, headers=AUTH)
    assert r.status_code == 501


@pytest.mark.parametrize(
    "bad",
    [
        event("card.review", {"card": "arp-what", "rating": 5}),
        event("lesson.complete", {"lesson": "arp-basics"}),
        {**event("lesson.complete", {"lesson": "arp-basics", "version": 1}), "client_event_id": "not-a-uuid"},
    ],
)
def test_sync_bad_known_event_is_422(client: TestClient, bad: dict[str, Any]) -> None:
    r = client.post("/v1/sync/events", json={"events": [bad]}, headers=AUTH)
    assert r.status_code == 422


def test_sync_batch_limit(client: TestClient) -> None:
    ev = [event("scenario.view", {"scenario": "ping-via-router", "completed": False}) for _ in range(501)]
    assert client.post("/v1/sync/events", json={"events": ev}, headers=AUTH).status_code == 422


def _ts_refs(node: Any) -> set[str]:
    if isinstance(node, dict):
        own = {node["x-ts-type"]} if "x-ts-type" in node else set()
        return own.union(*(_ts_refs(v) for v in node.values()))
    if isinstance(node, list):
        return set().union(*(_ts_refs(v) for v in node))
    return set()


def test_ts_types_exist_in_packages() -> None:
    """Каждый x-ts-type указывает на экспортируемый тип пакета, чтобы клиент мог его импортировать."""
    refs = _ts_refs(SPEC)
    assert {"@cryven/content-schema#Lesson", "@cryven/netsim#Topology"} <= refs
    for ref in refs:
        pkg, name = ref.removesuffix("[]").split("#")
        src = REPO / "packages" / pkg.removeprefix("@cryven/") / "src"
        text = "\n".join(f.read_text(encoding="utf-8") for f in src.rglob("*.ts"))
        assert re.search(rf"export (?:type|interface) {name}\b", text), ref
