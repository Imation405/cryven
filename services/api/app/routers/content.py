"""Опубликованный контент (ТЗ 3.2–3.4, 8). Реализация — A1.4."""

from fastapi import APIRouter, Depends, Query

from ..errors import not_implemented, responses
from ..schemas.common import Locale, Slug
from ..schemas.content import ContentBundle, I18nResponse, LessonResponse, Manifest, ScenarioResponse, TrackDetail, TrackSummary
from .common import Credentials, bearer, planned

router = APIRouter(prefix="/v1", tags=["контент"])
T = "A1.4"


@router.get("/content/manifest", response_model=Manifest, responses=responses(401, 501),
            **planned(T, "Версии опубликованного контента. Клиент сверяет с кешем и докачивает изменившееся."))
def manifest(cred: Credentials = Depends(bearer)) -> Manifest:
    raise not_implemented(T)


@router.get("/content/bundle", response_model=ContentBundle, responses=responses(401, 501),
            **planned(T, "Весь опубликованный контент одним ответом — для офлайн-кеша. Тексты — отдельно, `/i18n/{locale}`."))
def bundle(cred: Credentials = Depends(bearer)) -> ContentBundle:
    raise not_implemented(T)


@router.get("/tracks", response_model=list[TrackSummary], responses=responses(401, 501), **planned(T, "Каталог треков."))
def tracks(cred: Credentials = Depends(bearer)) -> list[TrackSummary]:
    raise not_implemented(T)


@router.get("/tracks/{track_id}", response_model=TrackDetail, responses=responses(401, 404, 501),
            **planned(T, "Трек с модулями и краткими данными уроков — для экрана «Путь»."))
def track(track_id: Slug, cred: Credentials = Depends(bearer)) -> TrackDetail:
    raise not_implemented(T)


@router.get("/lessons/{lesson_id}", response_model=LessonResponse, responses=responses(401, 404, 501),
            **planned(T, "Опубликованная версия урока."))
def lesson(lesson_id: Slug, cred: Credentials = Depends(bearer)) -> LessonResponse:
    raise not_implemented(T)


@router.get("/scenarios/{scenario_id}", response_model=ScenarioResponse, responses=responses(401, 404, 501),
            **planned(T, "Сценарий: топология и конфигурации; трассу клиент считает сам через `simulate()`."))
def scenario(scenario_id: Slug, cred: Credentials = Depends(bearer)) -> ScenarioResponse:
    raise not_implemented(T)


@router.get("/i18n/{locale}", response_model=I18nResponse, responses=responses(401, 501),
            **planned(T, "Тексты контента по ключам. С `since` — только изменения после этой версии."))
def i18n(locale: Locale, since: int | None = Query(default=None, ge=0, description="Версия из прошлого ответа"),
         cred: Credentials = Depends(bearer)) -> I18nResponse:
    raise not_implemented(T)
