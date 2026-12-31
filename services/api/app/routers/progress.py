"""Синхронизация и прогресс (ТЗ 3.14, 3.18) — A1.6; карточки (ТЗ 3.11) — A1.7."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from .. import progress
from ..accounts import Auth, require_auth
from ..content_store import snapshot
from ..db import get_session
from ..errors import not_implemented, responses
from ..schemas.progress import CardsDue, ProgressSummary
from ..schemas.sync import SyncRequest, SyncResponse
from ..schemas.sync import __doc__ as SYNC_RULES
from .common import Credentials, bearer, planned

router = APIRouter(prefix="/v1", tags=["прогресс"])


@router.post("/sync/events", response_model=SyncResponse, responses=responses(401, 503),
             description=f"Пакет событий из офлайн-очереди. Удалить из очереди: `accepted` + `duplicates` + `rejected`.\n\n{SYNC_RULES}")
def sync_events(req: SyncRequest, auth: Auth = Depends(require_auth), db: Session = Depends(get_session)) -> SyncResponse:
    result = progress.sync(db, auth.user, req.events, snapshot(db))
    db.commit()
    return result


@router.get("/progress", response_model=ProgressSummary, responses=responses(401, 503),
            description="Сводный прогресс: XP, уровень, серия, уроки, сценарии, тренажёры, освоение программы. "
            "Пропуски в серии закрываются заморозками при этом запросе, если заморозок хватает.")
def get_progress(auth: Auth = Depends(require_auth), db: Session = Depends(get_session)) -> ProgressSummary:
    result = progress.summary(db, auth.user, snapshot(db))
    db.commit()
    return result


@router.get("/cards/due", response_model=CardsDue, responses=responses(401, 501),
            **planned("A1.7", "Очередь повторения (FSRS). Оценки карточек приходят событиями `card.review` через `/sync/events`."))
def cards_due(limit: int = Query(default=50, ge=1, le=200), cred: Credentials = Depends(bearer)) -> CardsDue:
    raise not_implemented("A1.7")
