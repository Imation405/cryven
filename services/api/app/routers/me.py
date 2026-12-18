"""Профиль, цели, удаление аккаунта (ТЗ 3.1, 4). Реализация — A1.5."""

from fastapi import APIRouter, Depends, Response

from ..errors import not_implemented, responses
from ..schemas.me import Goals, User, UserUpdate
from .common import Credentials, bearer, planned

router = APIRouter(prefix="/v1/me", tags=["профиль"])
T = "A1.5"


@router.get("", response_model=User, responses=responses(401, 501), **planned(T, "Текущий пользователь."))
def get_me(cred: Credentials = Depends(bearer)) -> User:
    raise not_implemented(T)


@router.patch("", response_model=User, responses=responses(401, 501), **planned(T, "Изменить профиль: только переданные поля."))
def update_me(req: UserUpdate, cred: Credentials = Depends(bearer)) -> User:
    raise not_implemented(T)


@router.delete("", status_code=204, response_class=Response, responses=responses(401, 501),
               **planned(T, "Удалить аккаунт и все данные пользователя (требование App Store и Google Play). Необратимо."))
def delete_me(cred: Credentials = Depends(bearer)) -> Response:
    raise not_implemented(T)


@router.get("/goals", response_model=Goals, responses=responses(401, 404, 501),
            **planned(T, "Цели из онбординга; 404 — онбординг не пройден."))
def get_goals(cred: Credentials = Depends(bearer)) -> Goals:
    raise not_implemented(T)


@router.put("/goals", response_model=Goals, responses=responses(401, 501), **planned(T, "Сохранить цели из онбординга."))
def put_goals(req: Goals, cred: Credentials = Depends(bearer)) -> Goals:
    raise not_implemented(T)
