"""Профиль, цели, удаление аккаунта (ТЗ 3.1, 4)."""

from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from ..accounts import Auth, delete_account, require_auth, user_out
from ..db import get_session
from ..errors import ApiError, responses
from ..models import UserGoals
from ..schemas.me import Goals, User, UserUpdate

router = APIRouter(prefix="/v1/me", tags=["профиль"])


def _invalid(field: str, msg: str) -> ApiError:
    return ApiError(422, "validation_error", "Запрос не прошёл проверку", {"errors": [{"loc": ["body", field], "msg": msg, "type": "value_error"}]})


@router.get("", response_model=User, responses=responses(401), description="Текущий пользователь.")
def get_me(auth: Auth = Depends(require_auth), db: Session = Depends(get_session)) -> User:
    return user_out(db, auth.user)


@router.patch("", response_model=User, responses=responses(401),
              description="Изменить профиль: только переданные поля. `display_name` и `avatar_url` можно очистить через null; "
              "`timezone` — имя IANA (от него считаются дни серии).")
def update_me(req: UserUpdate, auth: Auth = Depends(require_auth), db: Session = Depends(get_session)) -> User:
    u, fields = auth.user, req.model_fields_set
    for f in ("locale", "timezone"):
        if f in fields and getattr(req, f) is None:
            raise _invalid(f, "Поле нельзя очистить")
    if req.timezone is not None:
        try:
            ZoneInfo(req.timezone)
        except (ZoneInfoNotFoundError, ValueError):
            raise _invalid("timezone", f"Неизвестный часовой пояс {req.timezone}") from None
    if req.avatar_url is not None and not req.avatar_url.startswith("https://"):
        raise _invalid("avatar_url", "Нужен адрес https://")
    for f in fields:
        setattr(u, f, getattr(req, f))
    db.commit()
    return user_out(db, u)


@router.delete("", status_code=204, response_class=Response, responses=responses(401),
               description="Удалить аккаунт (требование App Store и Google Play). Необратимо: персональные данные стираются, "
               "все сессии и способы входа удаляются.")
def delete_me(auth: Auth = Depends(require_auth), db: Session = Depends(get_session)) -> Response:
    delete_account(db, auth.user)
    db.commit()
    return Response(status_code=204)


@router.get("/goals", response_model=Goals, responses=responses(401, 404), description="Цели из онбординга; 404 `goals_not_set` — онбординг не пройден.")
def get_goals(auth: Auth = Depends(require_auth), db: Session = Depends(get_session)) -> Goals:
    g = db.get(UserGoals, auth.user.id)
    if g is None:
        raise ApiError(404, "goals_not_set", "Цели ещё не заданы — пройдите онбординг")
    return Goals(goal=g.goal, track=g.track, exam_date=g.exam_date, daily_minutes=g.daily_minutes, level_estimate=g.level_estimate)  # type: ignore[arg-type]


@router.put("/goals", response_model=Goals, responses=responses(401), description="Сохранить цели из онбординга (целиком).")
def put_goals(req: Goals, auth: Auth = Depends(require_auth), db: Session = Depends(get_session)) -> Goals:
    g = db.get(UserGoals, auth.user.id) or UserGoals(user_id=auth.user.id)
    g.goal, g.track, g.exam_date, g.daily_minutes, g.level_estimate = req.goal, req.track, req.exam_date, req.daily_minutes, req.level_estimate
    db.add(g)
    db.commit()
    return req
