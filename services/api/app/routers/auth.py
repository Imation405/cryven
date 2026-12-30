"""Вход (ТЗ 3.1). Гость, e-mail, токены — A1.5; телефон — A1.12; Apple и Google — A1.13."""

from typing import Literal

from fastapi import APIRouter, Depends, Response
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import phone_otp as otp
from .. import security
from ..accounts import Auth, absorb_guest, open_session, optional_auth, refresh_session, revoke_by_refresh, unauthorized, user_out
from ..db import get_session
from ..errors import ApiError, not_implemented, responses
from ..models import AuthIdentity, UserAccount
from ..sms import SmsSender, get_sms
from ..schemas.auth import (
    AuthResponse, EmailLoginRequest, EmailRegisterRequest, GuestRequest, LogoutRequest, OAuthRequest,
    PhoneOtpRequest, PhoneOtpResponse, PhoneVerifyRequest, RefreshRequest, TokenPair,
)
from .common import Credentials, bearer, planned

router = APIRouter(prefix="/v1/auth", tags=["вход"])

UPGRADE = (
    "Если запрос пришёл с токеном гостя, способ входа привязывается к гостевому аккаунту — прогресс сохраняется. "
    "Если такой аккаунт уже есть, вход выполняется в него, а прогресс гостя переносится (`merged_guest: true`). "
    "Сессия гостя на этом устройстве закрывается — дальше работать с новой парой токенов. "
    "Недействительный токен в запросе — 401, а не вход без гостя: так прогресс гостя не теряется молча."
)


def _guest(auth: Auth | None) -> Auth | None:
    return auth if auth is not None and auth.user.is_guest else None


def _respond(db: Session, user: UserAccount, pair: TokenPair, created: bool, merged: bool) -> AuthResponse:
    db.commit()
    return AuthResponse(tokens=pair, user=user_out(db, user), created=created, merged_guest=merged)


@router.post("/guest", status_code=201, response_model=AuthResponse, responses=responses(429),
             description="Гостевой аккаунт: можно учиться без регистрации, прогресс перенесётся при входе. "
             "Единственный ключ гостя — его refresh-токен: потерял — аккаунт не восстановить.")
def guest(req: GuestRequest, db: Session = Depends(get_session)) -> AuthResponse:
    user = UserAccount(is_guest=True)
    db.add(user)
    db.flush()
    return _respond(db, user, open_session(db, user, req.device), created=True, merged=False)


@router.post("/email/register", status_code=201, response_model=AuthResponse, responses=responses(401, 409, 429),
             description=f"Регистрация по e-mail и паролю; e-mail приводится к нижнему регистру, пароль хранится хешем scrypt. "
             f"409 `email_taken` — e-mail уже зарегистрирован. {UPGRADE}")
def email_register(req: EmailRegisterRequest, auth: Auth | None = Depends(optional_auth), db: Session = Depends(get_session)) -> AuthResponse:
    email = req.email.strip().lower()
    taken = ApiError(409, "email_taken", "Этот e-mail уже зарегистрирован — войдите по нему")
    if db.scalar(select(AuthIdentity.id).where(AuthIdentity.provider == "email", AuthIdentity.subject == email)):
        raise taken
    g = _guest(auth)
    if g is not None:
        user = g.user
        g.session.revoked_at = security.now()
    else:
        user = UserAccount()
        db.add(user)
    user.email, user.password_hash, user.is_guest = email, security.hash_password(req.password), False
    if req.display_name is not None:
        user.display_name = req.display_name
    try:
        db.flush()
        db.add(AuthIdentity(user_id=user.id, provider="email", subject=email))
        pair = open_session(db, user, req.device)
        return _respond(db, user, pair, created=g is None, merged=False)
    except IntegrityError:  # тот же e-mail зарегистрировали параллельно
        db.rollback()
        raise taken from None


@router.post("/email/login", response_model=AuthResponse, responses=responses(401, 429),
             description=f"Вход по e-mail и паролю. 401 `invalid_credentials` — неверный e-mail или пароль (что именно — не сообщается). {UPGRADE}")
def email_login(req: EmailLoginRequest, auth: Auth | None = Depends(optional_auth), db: Session = Depends(get_session)) -> AuthResponse:
    email = req.email.strip().lower()
    ident = db.scalar(select(AuthIdentity).where(AuthIdentity.provider == "email", AuthIdentity.subject == email))
    user = db.get(UserAccount, ident.user_id) if ident is not None else None
    if not security.verify_password(req.password, user.password_hash if user else None) or user is None:
        raise unauthorized("invalid_credentials", "Неверный e-mail или пароль")
    if user.password_hash is not None and security.needs_rehash(user.password_hash):
        user.password_hash = security.hash_password(req.password)
    g = _guest(auth)
    merged = g is not None and g.user.id != user.id
    if g is not None and merged:
        absorb_guest(db, g.user, user)
    return _respond(db, user, open_session(db, user, req.device), created=False, merged=merged)


@router.post("/phone/otp", status_code=202, response_model=PhoneOtpResponse, responses=responses(429, 503),
             description=f"Отправить SMS с кодом входа ({otp.CODE_DIGITS} цифр). Новый код отменяет прежний. "
             "Ответ не зависит от того, есть ли аккаунт с этим номером. Лимиты на номер: следующий код — через `retry_after_s`, "
             f"не больше {otp.MAX_SENDS} SMS в час. 429 `otp_too_soon` — код отправлен недавно, 429 `otp_send_limit` — "
             "лимит SMS исчерпан; сколько ждать — `details.retry_after_s` и заголовок `Retry-After`. "
             "503 `sms_unavailable` — SMS сейчас не отправить (код не потрачен, лимит не уменьшился).")
def phone_otp(req: PhoneOtpRequest, sms: SmsSender = Depends(get_sms), db: Session = Depends(get_session)) -> PhoneOtpResponse:
    expires, retry = otp.send_code(db, req.phone, sms)
    return PhoneOtpResponse(expires_in_s=expires, retry_after_s=retry)


@router.post("/phone/verify", response_model=AuthResponse, responses=responses(401, 429),
             description="Проверить код из SMS и войти; аккаунта с этим номером нет — он создаётся (`created: true`). "
             "Код одноразовый. 401 `code_expired` — код истёк, уже использован или не запрашивался; 401 `invalid_code` — "
             f"неверный код, `details.attempts_left` — сколько попыток осталось; после {otp.MAX_ATTEMPTS} неверных код "
             "гасится — 429 `too_many_attempts`, нужен новый код (`details.retry_after_s` — через сколько его можно запросить). "
             f"{UPGRADE}")
def phone_verify(req: PhoneVerifyRequest, auth: Auth | None = Depends(optional_auth), db: Session = Depends(get_session)) -> AuthResponse:
    # Строка кода остаётся заблокированной до коммита: второй вход по тому же коду ждёт и получает code_expired.
    otp.check_code(db, req.phone, req.code)
    g = _guest(auth)
    ident = db.scalar(select(AuthIdentity).where(AuthIdentity.provider == "phone", AuthIdentity.subject == req.phone))
    if ident is not None:
        user = db.get_one(UserAccount, ident.user_id)
        merged = g is not None and g.user.id != user.id
        if g is not None and merged:
            absorb_guest(db, g.user, user)
        return _respond(db, user, open_session(db, user, req.device), created=False, merged=merged)
    if g is not None:
        user = g.user
        g.session.revoked_at = security.now()
    else:
        user = UserAccount()
        db.add(user)
    user.phone, user.is_guest = req.phone, False
    db.flush()
    db.add(AuthIdentity(user_id=user.id, provider="phone", subject=req.phone))
    return _respond(db, user, open_session(db, user, req.device), created=g is None, merged=False)


@router.post("/oauth/{provider}", response_model=AuthResponse, responses=responses(401, 501),
             **planned("A1.13", f"Вход через Apple или Google по ID-токену с устройства. {UPGRADE}"))
def oauth(provider: Literal["apple", "google"], req: OAuthRequest, cred: Credentials = Depends(bearer)) -> AuthResponse:
    raise not_implemented("A1.13")


@router.post("/refresh", response_model=TokenPair, responses=responses(401),
             description="Новая пара токенов; refresh-токен одноразовый. Повтор старого refresh в течение 2 минут после обновления "
             "(ответ потерялся) снова выдаёт новую пару; позже — признак кражи: сессия отзывается (401 `refresh_reused`). "
             "401 `invalid_refresh` — токен истёк или неизвестен: нужно войти заново. "
             "Клиент обновляет токены одним запросом за раз, а не параллельно.")
def refresh(req: RefreshRequest, db: Session = Depends(get_session)) -> TokenPair:
    pair = refresh_session(db, req.refresh_token)
    db.commit()
    return pair


@router.post("/logout", status_code=204, response_class=Response, responses=responses(),
             description="Отозвать сессию этого устройства. Ответ 204 всегда, даже если токен уже недействителен.")
def logout(req: LogoutRequest, db: Session = Depends(get_session)) -> Response:
    revoke_by_refresh(db, req.refresh_token)
    db.commit()
    return Response(status_code=204)
