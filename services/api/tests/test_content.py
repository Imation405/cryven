"""Импорт пакета контента и методы контента на тестовой базе (A1.4)."""

import copy
import json
import os
import shutil
import subprocess
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.content_import import Bundle, ImportRejected, ImportStats, import_bundle, main, text_refs
from app.models import ContentRelease, ContentText, ContentVersion

from .conftest import REPO, bearer, needs_db, new_guest

pytestmark = needs_db


@pytest.fixture
def client(api: TestClient) -> TestClient:
    """Методы контента требуют токен — работаем как гость."""
    api.headers.update(bearer(new_guest(api)))
    return api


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


@pytest.mark.parametrize("url", ["/v1/content/manifest", "/v1/content/bundle", "/v1/tracks", "/v1/tracks/t1", "/v1/lessons/l1",
                                 "/v1/scenarios/s1", "/v1/i18n/ru"])
def test_content_needs_token(api: TestClient, url: str) -> None:
    r = api.get(url)
    assert (r.status_code, r.json()["error"]["code"], r.headers["www-authenticate"]) == (401, "unauthorized", "Bearer")


def texted() -> dict[str, Any]:
    """raw() с текстом для каждого ключа материалов, общей строкой и ключом, общим у черновика и видимого сценария."""
    data = raw()
    data["lessons"][1]["blocks"].append({"type": "text", "md_key": "shared.k"})
    data["scenarios"][0]["meta"]["description_key"] = "shared.k"
    keys = text_refs([data[k] for k in ("tracks", "lessons", "questions", "decks", "scenarios", "glossary")])
    data["texts"] = {"ru": {k: k.upper() for k in sorted(keys)} | {"common.ok": "OK"}, "en": {"les.l2.title": "L2", "common.ok": "OK"}}
    return data


DRAFT_ONLY = {"les.l2.title", "les.l2.intro"}  # тексты урока-черновика l2; shared.k нужен и видимому сценарию


def strings(client: TestClient, locale: str = "ru", since: int | None = None) -> dict[str, Any]:
    return client.get(f"/v1/i18n/{locale}" + (f"?since={since}" if since is not None else "")).json()


def test_texts_of_drafts_are_not_published(db: Session, client: TestClient) -> None:
    data = texted()
    apply(db, data)
    assert set(strings(client)["strings"]) == set(data["texts"]["ru"]) - DRAFT_ONLY  # общие и shared.k на месте
    assert set(strings(client, "en")["strings"]) == {"common.ok"}


def test_texts_follow_drafts_switch(db: Session, client: TestClient) -> None:
    data = texted()
    apply(db, data, drafts=True)
    first = strings(client)
    assert DRAFT_ONLY <= set(first["strings"])
    s = apply(db, data)  # черновики сняты: их строки удалены, остальные не тронуты
    assert s.texts == {"ru": 2, "en": 1}
    delta = strings(client, since=first["version"])
    assert (delta["full"], delta["strings"], sorted(delta["removed"])) == (False, {}, sorted(DRAFT_ONLY))
    assert not DRAFT_ONLY & set(strings(client)["strings"])
    second = strings(client)["version"]
    apply(db, data, drafts=True)  # и обратно: строки возвращаются новой версией
    back = strings(client, since=second)
    assert (set(back["strings"]), back["removed"]) == (DRAFT_ONLY, [])
    assert apply(db, data, drafts=True).release is None  # повтор — без изменений


def test_hidden_track_hides_its_texts(db: Session, client: TestClient) -> None:
    data = texted()
    data["tracks"][0]["status"] = "draft"
    apply(db, data)
    assert set(strings(client)["strings"]) == {"scn.s1.title", "shared.k", "common.ok"}  # сценарий виден, трек — нет


def test_dropped_module_hides_its_title(db: Session, client: TestClient) -> None:
    data = texted()
    data["tracks"][0]["modules"] = [{"id": "m1", "title_key": "track.t1.mod.m1", "is_free": True, "lessons": ["l1"]},
                                    {"id": "m2", "title_key": "track.t1.mod.m2", "is_free": False, "lessons": ["l2"]}]
    data["texts"]["ru"]["track.t1.mod.m2"] = "M2"
    apply(db, data)
    got = set(strings(client)["strings"])
    assert "track.t1.mod.m1" in got and "track.t1.mod.m2" not in got  # модуль без видимых уроков убран вместе с названием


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


needs_node = pytest.mark.skipif(NODE is None, reason="нет node — сборку пакета из content/ проверить нельзя")


def real_bundle(tmp_path: Path) -> dict[str, Any]:
    out = tmp_path / "bundle.json"
    subprocess.run(["npm", "run", "-s", "content:bundle", "--", str(out)], cwd=REPO, check=True, env=os.environ, capture_output=True)
    data: dict[str, Any] = json.loads(out.read_bytes())
    return data


@needs_node
def test_real_content_clean_import_and_drafts_switch(db: Session, client: TestClient, tmp_path: Path) -> None:
    """Проверка владельца на #3: чистый импорт без --drafts, затем --drafts и обратно (трек basics — черновик)."""
    data = real_bundle(tmp_path)
    apply(db, data)
    m = client.get("/v1/content/manifest").json()
    assert (m["tracks"], m["lessons"], m["questions"], m["decks"]) == ([], [], [], [])
    assert len(m["scenarios"]) == len(data["scenarios"])
    everything = text_refs([data[k] for k in ("tracks", "lessons", "questions", "decks", "scenarios", "glossary")])
    public = text_refs([data["scenarios"], data["glossary"]])
    expected = {k for k in data["texts"]["ru"] if k in public or k not in everything}
    clean = strings(client)
    assert set(clean["strings"]) == expected
    assert "les.arp-basics.exam" not in clean["strings"] and "cards.arp-purpose.back" not in clean["strings"]

    apply(db, data, drafts=True)
    with_drafts = strings(client)
    hidden = set(with_drafts["strings"]) - expected
    assert {"les.arp-basics.exam", "cards.arp-purpose.back"} <= hidden
    assert set(strings(client, since=clean["version"])["strings"]) == hidden

    apply(db, data)
    delta = strings(client, since=with_drafts["version"])
    assert (delta["strings"], sorted(delta["removed"])) == ({}, sorted(hidden))


@needs_node
def test_real_content_matches_examples(db: Session, client: TestClient, tmp_path: Path) -> None:
    """content/ → npm run content:bundle → импорт → API отдаёт то же, что в docs/api/examples."""
    apply(db, real_bundle(tmp_path), drafts=True)  # трек basics пока черновик
    examples = REPO / "docs" / "api" / "examples"
    for url, name in [("/v1/lessons/arp-basics", "lesson"), ("/v1/tracks/basics", "track-detail"), ("/v1/scenarios/ping-via-router", "scenario")]:
        assert client.get(url).json() == json.loads((examples / f"{name}.json").read_text(encoding="utf-8")), name
    assert client.get("/v1/i18n/ru").json()["strings"]["les.arp-basics.title"] == "ARP: как узнать MAC-адрес по IP"
