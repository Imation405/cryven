"""Импорт пакета контента и методы контента на тестовой базе (A1.4)."""

import copy
import json
import os
import shutil
import subprocess
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, func, select, text
from sqlalchemy.orm import Session

from app.content_import import Bundle, ImportRejected, ImportStats, import_bundle, main
from app.main import app
from app.models import ContentRelease, ContentText, ContentVersion

from .conftest import REPO, TEST_DB, needs_db

pytestmark = needs_db
ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture
def db(monkeypatch: pytest.MonkeyPatch) -> Iterator[Session]:
    cfg = Config(str(ROOT / "alembic.ini"))
    cfg.attributes["url"] = TEST_DB
    command.upgrade(cfg, "head")
    engine = create_engine(TEST_DB or "")
    with engine.begin() as c:
        c.execute(text("TRUNCATE content_versions, content_releases, content_texts RESTART IDENTITY"))
    monkeypatch.setenv("CRYVEN_DATABASE_URL", TEST_DB or "")
    with Session(engine) as s:
        yield s
    engine.dispose()


@pytest.fixture
def client(db: Session) -> TestClient:
    return TestClient(app)


def raw() -> dict[str, Any]:
    """Маленький пакет: опубликованный урок l1 со сценарием, вопросом и карточкой, черновик l2."""
    module = {"id": "m1", "title_key": "track.t1.mod.m1", "is_free": True, "lessons": ["l1", "l2"]}
    track = {"id": "t1", "title_key": "track.t1.title", "description_key": "track.t1.description", "vendor": "neutral",
             "is_free": True, "status": "published", "objectives": [{"code": "1", "title_key": "track.t1.obj.1"}], "modules": [module]}
    l1 = {"id": "l1", "title_key": "les.l1.title", "est_minutes": 5, "objectives": ["t1:1"], "blocks": [
        {"type": "sim", "scenario": "s1", "mode": "watch"}, {"type": "quiz", "questions": ["q1"]}, {"type": "cards", "cards": ["c1"]}]}
    l2 = {"id": "l2", "title_key": "les.l2.title", "est_minutes": 7, "is_free": False, "status": "draft", "objectives": ["t1:1"],
          "blocks": [{"type": "text", "md_key": "les.l2.intro"}]}
    q = {"id": "q1", "track": "t1", "objective": "t1:1", "type": "single"}
    q2 = {"id": "q2", "track": "t1", "objective": "t1:1", "type": "single"}
    deck = {"id": "d1", "title_key": "deck.d1", "track": "t1", "cards": [{"id": "c1", "front_key": "c.c1.front", "back_key": "c.c1.back"}]}
    scn = {"meta": {"id": "s1", "title_key": "scn.s1.title", "protocols": ["arp"], "kind": "watch", "is_free": True},
           "topology": {"nodes": []}, "scenario": {"actions": []}}
    return {"format": 1, "tracks": [track], "lessons": [l1, l2], "questions": [q, q2], "decks": [deck],
            "glossary": {"terms": []}, "scenarios": [scn], "texts": {"ru": {"a": "A", "b": "B", "c": "C"}}, "media": []}


def apply(db: Session, data: dict[str, Any], drafts: bool = False) -> ImportStats:
    with Session(db.get_bind()) as s, s.begin():
        return import_bundle(s, Bundle.model_validate(data), drafts=drafts)


def count(db: Session, model: Any) -> int:
    with Session(db.get_bind()) as s:
        return s.scalar(select(func.count()).select_from(model)) or 0


def test_import_is_idempotent(db: Session) -> None:
    first = apply(db, raw())
    assert (first.release, first.added, first.texts) == (1, 7, {"ru": 3})  # t1 l1 q1 q2 d1 s1 + глоссарий
    rows = (count(db, ContentVersion), count(db, ContentRelease), count(db, ContentText))
    again = apply(db, raw())
    assert (again.release, again.added, again.changed, again.removed) == (None, 0, 0, 0)
    assert again.unchanged == first.added
    assert (count(db, ContentVersion), count(db, ContentRelease), count(db, ContentText)) == rows


def test_drafts_and_track_filtering(db: Session, client: TestClient) -> None:
    apply(db, raw())
    assert client.get("/v1/lessons/l2").status_code == 404
    t = client.get("/v1/tracks/t1").json()
    assert t["track"]["modules"][0]["lessons"] == ["l1"] and list(t["lessons"]) == ["l1"]

    s = apply(db, raw(), drafts=True)
    assert (s.added, s.changed) == (1, 1)  # l2 появился, трек изменился (в модуле стало два урока)
    t = client.get("/v1/tracks/t1").json()
    assert t["version"] == 2 and t["track"]["modules"][0]["lessons"] == ["l1", "l2"]
    assert t["lessons"]["l2"]["is_free"] is False and t["lessons"]["l1"]["is_free"] is True  # по умолчанию — как у модуля

    s = apply(db, raw())  # снова без черновиков: l2 снят с публикации
    assert s.removed == 1 and client.get("/v1/lessons/l2").status_code == 404


def test_hidden_track_hides_lessons_questions_decks(db: Session, client: TestClient) -> None:
    data = raw()
    data["tracks"][0]["status"] = "archived"
    apply(db, data, drafts=True)  # архивный трек не виден даже с черновиками
    m = client.get("/v1/content/manifest").json()
    assert (m["tracks"], m["lessons"], m["questions"], m["decks"]) == ([], [], [], [])
    assert m["scenarios"] == [{"id": "s1", "version": 1}]  # сценарии не привязаны к треку


def test_module_without_visible_lessons_is_dropped(db: Session, client: TestClient) -> None:
    data = raw()
    data["tracks"][0]["modules"] = [{"id": "m1", "title_key": "k", "is_free": True, "lessons": ["l1"]},
                                    {"id": "m2", "title_key": "k", "is_free": False, "lessons": ["l2"]}]
    apply(db, data)
    assert [m["id"] for m in client.get("/v1/tracks/t1").json()["track"]["modules"]] == ["m1"]


def test_unpublished_reference_rejects_import(db: Session) -> None:
    data = raw()
    data["scenarios"][0]["meta"]["status"] = "draft"
    with pytest.raises(ImportRejected, match="урок l1, блок 0: сценарий s1"):
        apply(db, data)
    assert count(db, ContentRelease) == 0
    assert apply(db, data, drafts=True).release == 1  # с черновиками — можно


def test_change_and_remove(db: Session, client: TestClient) -> None:
    apply(db, raw())
    data = raw()
    data["lessons"][0]["est_minutes"] = 6
    data["questions"] = data["questions"][:1]  # q2 удалён
    s = apply(db, data)
    assert (s.release, s.changed, s.removed, s.unchanged) == (2, 1, 1, 5)
    assert client.get("/v1/lessons/l1").json()["version"] == 2
    m = client.get("/v1/content/manifest").json()
    assert m["content_version"] == "2" and m["questions"] == [{"id": "q1", "version": 1}]
    assert m["published_at"].endswith("Z")  # сервер отдаёт время в UTC

    data["questions"] = raw()["questions"]  # q2 вернулся — новая версия, а не первая
    apply(db, data)
    assert client.get("/v1/content/manifest").json()["questions"] == [{"id": "q1", "version": 1}, {"id": "q2", "version": 3}]


def test_i18n_versions_and_delta(db: Session, client: TestClient) -> None:
    apply(db, raw())
    data = raw()
    data["texts"] = {"ru": {"a": "A2", "c": "C", "d": "D"}, "en": {"a": "A"}}
    s = apply(db, data)
    assert s.texts == {"ru": 3, "en": 1}  # a изменён, d добавлен, b удалён
    full = client.get("/v1/i18n/ru").json()
    assert full == {"locale": "ru", "version": 2, "full": True, "strings": {"a": "A2", "c": "C", "d": "D"}, "removed": []}
    delta = client.get("/v1/i18n/ru?since=1").json()
    assert (delta["full"], delta["strings"], delta["removed"]) == (False, {"a": "A2", "d": "D"}, ["b"])
    assert client.get("/v1/i18n/ru?since=2").json()["strings"] == {}
    assert client.get("/v1/i18n/ru?since=9").json()["full"] is True  # база новее клиента не бывает — отдаём всё
    assert client.get("/v1/i18n/uz").json() == {"locale": "uz", "version": 0, "full": True, "strings": {}, "removed": []}
    assert client.get("/v1/content/manifest").json()["i18n"] == {"en": 1, "ru": 2}


@pytest.mark.parametrize("url", ["/v1/tracks/Bad_Slug", "/v1/lessons/" + "x" * 81, "/v1/i18n/de", "/v1/i18n/ru?since=-1"])
def test_bad_parameters(client: TestClient, url: str) -> None:
    r = client.get(url)
    assert (r.status_code, r.json()["error"]["code"]) == (422, "validation_error")


def test_api_without_content(client: TestClient) -> None:
    r = client.get("/v1/content/manifest")
    assert (r.status_code, r.json()["error"]["code"]) == (503, "content_unavailable")


def test_catalog_bundle_and_scenario(db: Session, client: TestClient) -> None:
    apply(db, raw())
    assert client.get("/v1/tracks").json() == [{"id": "t1", "title_key": "track.t1.title", "description_key": "track.t1.description",
                                               "vendor": "neutral", "is_free": True, "lesson_count": 1, "version": 1}]
    b = client.get("/v1/content/bundle").json()
    assert [x["id"] for x in b["lessons"]] == ["l1"] and b["content_version"] == "1"
    assert b["scenarios"] == [{**raw()["scenarios"][0], "version": 1}]
    assert client.get("/v1/scenarios/s1").json()["topology"] == {"nodes": []}
    assert client.get("/v1/scenarios/nope").status_code == 404


def test_cli(db: Session, tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    f = tmp_path / "bundle.json"
    f.write_text(json.dumps(raw()))
    assert main([str(f)]) == 0 and "релиз 1" in capsys.readouterr().out
    assert main([str(f)]) == 0 and "изменений нет" in capsys.readouterr().out
    bad = copy.deepcopy(raw())
    bad["questions"] = []
    f.write_text(json.dumps(bad))
    assert main([str(f)]) == 1 and "вопрос q1 не опубликован" in capsys.readouterr().err


NODE = shutil.which("node")


@pytest.mark.skipif(NODE is None, reason="нет node — сборку пакета из content/ проверить нельзя")
def test_real_content_matches_examples(db: Session, client: TestClient, tmp_path: Path) -> None:
    """content/ → npm run content:bundle → импорт → API отдаёт то же, что в docs/api/examples."""
    out = tmp_path / "bundle.json"
    subprocess.run(["npm", "run", "-s", "content:bundle", "--", str(out)], cwd=REPO, check=True, env=os.environ, capture_output=True)
    apply(db, json.loads(out.read_bytes()), drafts=True)  # трек basics пока черновик
    examples = REPO / "docs" / "api" / "examples"
    for url, name in [("/v1/lessons/arp-basics", "lesson"), ("/v1/tracks/basics", "track-detail"), ("/v1/scenarios/ping-via-router", "scenario")]:
        assert client.get(url).json() == json.loads((examples / f"{name}.json").read_text(encoding="utf-8")), name
    assert client.get("/v1/i18n/ru").json()["strings"]["les.arp-basics.title"] == "ARP: как узнать MAC-адрес по IP"
