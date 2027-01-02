"""Аккаунты и сессии: проверка токена, выдача и обновление токенов, перенос гостя, удаление аккаунта."""

from dataclasses import dataclass

from fastapi import Depends
from sqlalchemy import delete, or_, select, update
from sqlalchemy.orm import Session

from . import phone_otp, security
from .db import get_session
from .errors import ApiError
from .models import (
    AuthIdentity, AuthSession, CardProgress, CardReview, LearningEvent, LessonProgress, QuizAnswer, ScenarioView, StreakFreeze, TrainerSession, UserAccount,
    UserGoals, UserStreak, XpEvent,
)
from .progress import replay
from .routers.common import Credentials, bearer
from .schemas.auth import DeviceInfo, TokenPair
from .schemas.me import User


@dataclass(frozen=True)
class Auth:
    user: UserAccount
    session: AuthSession


def unauthorized(code: str = "unauthorized", message: str = "Нужен действительный access-токен") -> ApiError:
    return ApiError(401, code, message, headers={"WWW-Authenticate": "Bearer"})


def _check(token: str, db: Session) -> Auth:
    row = db.execute(
        select(AuthSession, UserAccount)
        .join(UserAccount, UserAccount.id == AuthSession.user_id)
        .where(AuthSession.access_hash == security.token_hash(token), AuthSession.revoked_at.is_(None), UserAccount.deleted_at.is_(None))
    ).first()
    if row is None:
        raise unauthorized()
    if row.AuthSession.access_expires_at <= security.now():
        raise unauthorized("token_expired", "Access-токен истёк: обновите пару через /v1/auth/refresh")
    return Auth(row.UserAccount, row.AuthSession)


def require_auth(cred: Credentials = Depends(bearer), db: Session = Depends(get_session)) -> Auth:
    if cred is None:
        raise unauthorized()
    return _check(cred.credentials, db)


def optional_auth(cred: Credentials = Depends(bearer), db: Session = Depends(get_session)) -> Auth | None:
    """Для входа: токена может не быть, но присланный токен обязан быть действительным (иначе прогресс гостя потеряется молча)."""
    return None if cred is None else _check(cred.credentials, db)


def _issue(s: AuthSession) -> TokenPair:
    access, refresh = security.new_token("a"), security.new_token("r")
    t = security.now()
    s.access_hash, s.access_expires_at = security.token_hash(access), t + security.ACCESS_TTL
    s.refresh_hash, s.expires_at = security.token_hash(refresh), t + security.REFRESH_TTL
    return TokenPair(
        access_token=access, access_expires_in_s=int(security.ACCESS_TTL.total_seconds()),
        refresh_token=refresh, refresh_expires_in_s=int(security.REFRESH_TTL.total_seconds()),
    )


def open_session(db: Session, user: UserAccount, device: DeviceInfo) -> TokenPair:
    s = AuthSession(user_id=user.id, platform=device.platform, app_version=device.app_version)
    pair = _issue(s)
    db.add(s)
    user.last_login_at = security.now()
    return pair


def refresh_session(db: Session, refresh_token: str) -> TokenPair:
    """Ротация refresh. Старый refresh в окне REFRESH_GRACE — повтор после потерянного ответа: новая пара.
    Позже — признак кражи: сессия отзывается."""
    h, t = security.token_hash(refresh_token), security.now()
    alive = AuthSession.revoked_at.is_(None)
    s = db.scalar(select(AuthSession).where(AuthSession.refresh_hash == h, alive).with_for_update())
    if s is not None:
        if s.expires_at <= t:
            raise unauthorized("invalid_refresh", "Refresh-токен истёк — нужно войти заново")
        s.prev_refresh_hash, s.rotated_at = h, t
        return _issue(s)
    s = db.scalar(select(AuthSession).where(AuthSession.prev_refresh_hash == h, alive).with_for_update())
    if s is None:
        raise unauthorized("invalid_refresh", "Refresh-токен недействителен — нужно войти заново")
    if s.rotated_at is not None and t - s.rotated_at <= security.REFRESH_GRACE:
        return _issue(s)  # окно не продлевается: prev_refresh_hash и rotated_at прежние
    s.revoked_at = t
    db.commit()  # отзыв сохраняется, хотя ответ — ошибка
    raise unauthorized("refresh_reused", "Refresh-токен уже использован — сессия отозвана, нужно войти заново")


def revoke_by_refresh(db: Session, refresh_token: str) -> None:
    h = security.token_hash(refresh_token)
    db.execute(
        update(AuthSession)
        .where(or_(AuthSession.refresh_hash == h, AuthSession.prev_refresh_hash == h), AuthSession.revoked_at.is_(None))
        .values(revoked_at=security.now())
    )


# Всё, что принадлежит пользователю, кроме самой строки users. Новая таблица с user_id — добавить сюда.
USER_DATA = (AuthIdentity, AuthSession, UserGoals, LearningEvent, LessonProgress, ScenarioView, QuizAnswer, TrainerSession, XpEvent,
             UserStreak, StreakFreeze, CardProgress, CardReview)


def absorb_guest(db: Session, guest: UserAccount, target: UserAccount) -> None:
    """Перенос гостя в существующий аккаунт: журнал событий гостя применяется к аккаунту (прогресс, XP, серия),
    цели — если у аккаунта их нет. Затем гость удаляется."""
    if db.get(UserGoals, target.id) is None:
        db.execute(update(UserGoals).where(UserGoals.user_id == guest.id).values(user_id=target.id))
    replay(db, guest, target)
    delete_account(db, guest)


def delete_account(db: Session, user: UserAccount) -> None:
    """Персональные данные стираются, все данные пользователя (вход, цели, прогресс) удаляются; остаётся пустая строка users."""
    for model in USER_DATA:
        db.execute(delete(model).where(model.user_id == user.id))
    if user.phone is not None:
        phone_otp.forget(db, user.phone)
    user.display_name = user.email = user.phone = user.password_hash = user.avatar_url = None
    user.deleted_at = security.now()


def user_out(db: Session, user: UserAccount) -> User:
    providers = db.scalars(select(AuthIdentity.provider).where(AuthIdentity.user_id == user.id).distinct().order_by(AuthIdentity.provider))
    return User(
        id=user.id, display_name=user.display_name, email=user.email, phone=user.phone, avatar_url=user.avatar_url,
        locale=user.locale, timezone=user.timezone, is_guest=user.is_guest, identities=list(providers),  # type: ignore[arg-type]
        created_at=user.created_at,
    )
