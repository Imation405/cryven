"""Синхронизация, прогресс, карточки (ТЗ 3.11, 3.14, 3.18). Реализация — A1.6 и A1.7."""

from fastapi import APIRouter, Depends, Query

from ..errors import not_implemented, responses
from ..schemas.progress import CardsDue, ProgressSummary
from ..schemas.sync import SyncRequest, SyncResponse
from ..schemas.sync import __doc__ as SYNC_RULES
from .common import Credentials, bearer, planned

router = APIRouter(prefix="/v1", tags=["прогресс"])


@router.post("/sync/events", response_model=SyncResponse, responses=responses(401, 501),
             **planned("A1.6", f"Пакет событий из офлайн-очереди.\n\n{SYNC_RULES}"))
def sync_events(req: SyncRequest, cred: Credentials = Depends(bearer)) -> SyncResponse:
    raise not_implemented("A1.6")


@router.get("/progress", response_model=ProgressSummary, responses=responses(401, 501),
            **planned("A1.6", "Сводный прогресс: XP, уровень, серия, уроки, тренажёры, освоение программы."))
def progress(cred: Credentials = Depends(bearer)) -> ProgressSummary:
    raise not_implemented("A1.6")


@router.get("/cards/due", response_model=CardsDue, responses=responses(401, 501),
            **planned("A1.7", "Очередь повторения (FSRS). Оценки карточек приходят событиями `card.review` через `/sync/events`."))
def cards_due(limit: int = Query(default=50, ge=1, le=200), cred: Credentials = Depends(bearer)) -> CardsDue:
    raise not_implemented("A1.7")
