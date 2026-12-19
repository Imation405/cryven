"""Опубликованный контент (ТЗ 3.2–3.4, 8). Что считается опубликованным, решает импорт (app/content_import.py)."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from ..content_store import Snapshot, snapshot, texts
from ..db import get_session
from ..errors import responses
from ..schemas.common import Locale, Slug
from ..schemas.content import (
    ContentBundle, ContentRef, I18nResponse, LessonResponse, LessonSummary, Manifest, ScenarioResponse, TrackDetail, TrackSummary,
)
from .common import Credentials, bearer

router = APIRouter(prefix="/v1", tags=["контент"])
# Снимок контента берётся в теле метода, а не зависимостью: иначе 503 «контента нет» перекрыл бы 422 по параметрам.
AUTH_NOTE = "\n\nТокен пока не проверяется — проверка появится с входом (A1.5)."


def _refs(s: Snapshot, kind: str) -> list[ContentRef]:
    return [ContentRef(id=slug, version=item.version) for slug, item in s.all(kind)]


def _scenario(slug: str, s: Snapshot) -> ScenarioResponse:
    item = s.get("scenario", slug)
    return ScenarioResponse(**item.data, version=item.version)


@router.get("/content/manifest", response_model=Manifest, responses=responses(401, 503),
            description="Версии опубликованного контента. Клиент сверяет с кешем и докачивает изменившееся." + AUTH_NOTE)
def manifest(session: Session = Depends(get_session), cred: Credentials = Depends(bearer)) -> Manifest:
    s = snapshot(session)
    return Manifest(
        content_version=str(s.release), published_at=s.published_at,
        tracks=_refs(s, "track"), lessons=_refs(s, "lesson"), scenarios=_refs(s, "scenario"),
        questions=_refs(s, "question"), decks=_refs(s, "deck"),
        glossary_version=s.get("glossary", "glossary").version, i18n=s.i18n,  # type: ignore[arg-type]
    )


@router.get("/content/bundle", response_model=ContentBundle, responses=responses(401, 503),
            description="Весь опубликованный контент одним ответом — для офлайн-кеша. Тексты — отдельно, `/i18n/{locale}`." + AUTH_NOTE)
def bundle(session: Session = Depends(get_session), cred: Credentials = Depends(bearer)) -> ContentBundle:
    s = snapshot(session)
    data = {kind: [item.data for _, item in s.all(kind)] for kind in ("track", "lesson", "question", "deck")}
    return ContentBundle(
        content_version=str(s.release), tracks=data["track"], lessons=data["lesson"], questions=data["question"],
        decks=data["deck"], glossary=s.get("glossary", "glossary").data,
        scenarios=[_scenario(slug, s) for slug, _ in s.all("scenario")],
    )


@router.get("/tracks", response_model=list[TrackSummary], responses=responses(401, 503), description="Каталог треков." + AUTH_NOTE)
def tracks(session: Session = Depends(get_session), cred: Credentials = Depends(bearer)) -> list[TrackSummary]:
    s = snapshot(session)
    return [
        TrackSummary(
            id=slug, title_key=t.data["title_key"], description_key=t.data["description_key"], vendor=t.data["vendor"],
            is_free=t.data["is_free"], lesson_count=sum(len(m["lessons"]) for m in t.data["modules"]), version=t.version,
        )
        for slug, t in s.all("track")
    ]


@router.get("/tracks/{track_id}", response_model=TrackDetail, responses=responses(401, 404, 503),
            description="Трек с модулями и краткими данными уроков — для экрана «Путь»." + AUTH_NOTE)
def track(track_id: Slug, session: Session = Depends(get_session), cred: Credentials = Depends(bearer)) -> TrackDetail:
    s = snapshot(session)
    t = s.get("track", track_id)
    lessons = {}
    for m in t.data["modules"]:
        for lid in m["lessons"]:
            x = s.get("lesson", lid).data
            lessons[lid] = LessonSummary(id=lid, title_key=x["title_key"], est_minutes=x["est_minutes"],
                                         is_free=x.get("is_free", m["is_free"]), objectives=x["objectives"])
    return TrackDetail(track=t.data, lessons=lessons, version=t.version)


@router.get("/lessons/{lesson_id}", response_model=LessonResponse, responses=responses(401, 404, 503),
            description="Опубликованная версия урока." + AUTH_NOTE)
def lesson(lesson_id: Slug, session: Session = Depends(get_session), cred: Credentials = Depends(bearer)) -> LessonResponse:
    s = snapshot(session)
    item = s.get("lesson", lesson_id)
    return LessonResponse(lesson=item.data, version=item.version)


@router.get("/scenarios/{scenario_id}", response_model=ScenarioResponse, responses=responses(401, 404, 503),
            description="Сценарий: топология и конфигурации; трассу клиент считает сам через `simulate()`." + AUTH_NOTE)
def scenario(scenario_id: Slug, session: Session = Depends(get_session), cred: Credentials = Depends(bearer)) -> ScenarioResponse:
    s = snapshot(session)
    return _scenario(scenario_id, s)


@router.get("/i18n/{locale}", response_model=I18nResponse, responses=responses(401, 503),
            description="Тексты контента по ключам. С `since` — только изменения после этой версии "
            "(если `since` больше текущей версии — все строки заново, `full: true`)." + AUTH_NOTE)
def i18n(locale: Locale, since: int | None = Query(default=None, ge=0, description="Версия из прошлого ответа"),
         session: Session = Depends(get_session), cred: Credentials = Depends(bearer)) -> I18nResponse:
    version, full, strings, removed = texts(session, locale, since)
    return I18nResponse(locale=locale, version=version, full=full, strings=strings, removed=removed)
