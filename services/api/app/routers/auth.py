"""Вход (ТЗ 3.1). Гость, e-mail, токены — A1.5; телефон — A1.12; Apple и Google — A1.13."""

import hashlib
from typing import Any, Literal

from fastapi import APIRouter, Depends, Response
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import limits, oidc, security
from .. import phone_otp as otp
from ..accounts import Auth, absorb_guest, open_session, optional_auth, refresh_session, revoke_by_refresh, unauthorized, user_out
from ..db import get_session
from ..errors import ApiError, responses, too_many
from ..models import AuthIdentity, UserAccount
from ..schemas.auth import (
    AuthResponse, DeviceInfo, EmailLoginRequest, EmailRegisterRequest, GuestRequest, LogoutRequest, OAuthRequest,
    PhoneOtpRequest, PhoneOtpResponse, PhoneVerifyRequest, RefreshRequest, TokenPair,
)
from ..sms import SmsSender, get_sms

router = APIRouter(prefix="/v1/auth", tags=["вход"])

UPGRADE = (
    "Если запрос пришёл с токеном гостя, способ входа привязывается к гостевому аккаунту — прогресс сохраняется. "
    "Если такой аккаунт уже есть, вход выполняется в него, а прогресс гостя переносится (`merged_guest: true`). "
    "Сессия гостя на этом устройстве закрывается — дальше работать с новой парой токенов. "
    "Недействительный токен в запросе — 401, а не вход без гостя: так прогресс гостя не теряется молча."
)
RATE = ("429 `rate_limited` — слишком много запросов с этого адреса (лимиты — docs/CONTRACTS.md, раздел 2); "
        "сколько ждать — `details.retry_after_s` и заголовок `Retry-After`.")


def _limit(name: str) -> list[Any]:
    return [Depends(limits.per_ip(name))]


def _guest(auth: Auth | None) -> Auth | None:
    return auth if auth is not None and auth.user.is_guest else None


def _respond(db: Session, user: UserAccount, pair: TokenPair, created: bool, merged: bool) -> AuthResponse:
    db.commit()
    return AuthResponse(tokens=pair, user=user_out(db, user), created=created, merged_guest=merged)


def _identity_login(db: Session, provider: str, subject: str, auth: Auth | None, device: DeviceInfo, *,
                    phone: str | None = None, display_name: str | None = None) -> AuthResponse:
    """Вход внешним способом (телефон, Apple, Google): аккаунт находится по (provider, subject) или создаётся;
    гость привязывается или переносится (UPGRADE). Первые входы одним способом идут по очереди (advisory-блокировка
    до коммита), поэтому два параллельных запроса не создают два аккаунта."""
    key = int.from_bytes(hashlib.sha256(f"identity:{provider}:{subject}".encode()).digest()[:8], "big", signed=True)
    db.execute(select(func.pg_advisory_xact_lock(key)))
    g = _guest(auth)
    ident = db.scalar(select(AuthIdentity).where(AuthIdentity.provider == provider, AuthIdentity.subject == subject))
    if ident is not None:
        user = db.get_one(UserAccount, ident.user_id)
        merged = g is not None and g.user.id != user.id
        if g is not None and merged:
            absorb_guest(db, g.user, user)
        return _respond(db, user, open_session(db, user, device), created=False, merged=merged)
    if g is not None:
        user = g.user
        g.session.revoked_at = security.now()
    else:
        user = UserAccount()
        db.add(user)
    user.is_guest = False
    if phone is not None:
        user.phone = phone
    if display_name is not None and user.display_name is None:
        user.display_name = display_name
    db.flush()
    db.add(AuthIdentity(user_id=user.id, provider=provider, subject=subject))
    return _respond(db, user, open_session(db, user, device), created=g is None, merged=False)


@router.post("/guest", status_code=201, response_model=AuthResponse, responses=responses(429), dependencies=_limit("guest"),
             description="Гостевой аккаунт: можно учиться без регистрации, прогресс перенесётся при входе. "
             f"Единственный ключ гостя — его refresh-токен: потерял — аккаунт не восстановить. {RATE}")
def guest(req: GuestRequest, db: Session = Depends(get_session)) -> AuthResponse:
    user = UserAccount(is_guest=True)
    db.add(user)
    db.flush()
    return _respond(db, user, open_session(db, user, req.device), created=True, merged=False)


@router.post("/email/register", status_code=201, response_model=AuthResponse, responses=responses(401, 409, 429),
             dependencies=_limit("email_register"),
             description=f"Регистрация по e-mail и паролю; e-mail приводится к нижнему регистру, пароль хранится хешем scrypt. "
             f"409 `email_taken` — e-mail уже зарегистрирован. {RATE} {UPGRADE}")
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


@router.post("/email/login", response_model=AuthResponse, responses=responses(401, 429), dependencies=_limit("email_login"),
             description="Вход по e-mail и паролю. 401 `invalid_credentials` — неверный e-mail или пароль (что именно — не сообщается). "
             f"После {limits.RULES['email_login_failures'].limit} неверных паролей за "
             f"{int(limits.RULES['email_login_failures'].window.total_seconds() // 60)} минут вход по этому e-mail временно закрыт — "
             f"429 `too_many_failed_logins` (пароль тогда не проверяется). {RATE} {UPGRADE}")
def email_login(req: EmailLoginRequest, auth: Auth | None = Depends(optional_auth), db: Session = Depends(get_session)) -> AuthResponse:
    email = req.email.strip().lower()
    wait = limits.blocked("email_login_failures", email)
    if wait is not None:
        raise too_many("too_many_failed_logins", "Слишком много неверных паролей для этого e-mail — попробуйте позже", wait)
    ident = db.scalar(select(AuthIdentity).where(AuthIdentity.provider == "email", AuthIdentity.subject == email))
    user = db.get(UserAccount, ident.user_id) if ident is not None else None
    if not security.verify_password(req.password, user.password_hash if user else None) or user is None:
        limits.hit("email_login_failures", email)  # своя транзакция: откат запроса счётчик не отменит
        raise unauthorized("invalid_credentials", "Неверный e-mail или пароль")
    if user.password_hash is not None and security.needs_rehash(user.password_hash):
        user.password_hash = security.hash_password(req.password)
    g = _guest(auth)
    merged = g is not None and g.user.id != user.id
    if g is not None and merged:
        absorb_guest(db, g.user, user)
    return _respond(db, user, open_session(db, user, req.device), created=False, merged=merged)


@router.post("/phone/otp", status_code=202, response_model=PhoneOtpResponse, responses=responses(429, 503),
             dependencies=_limit("phone_otp"),
             description=f"Отправить SMS с кодом входа ({otp.CODE_DIGITS} цифр). Новый код отменяет прежний. "
             "Ответ не зависит от того, есть ли аккаунт с этим номером. Лимиты на номер: следующий код — через `retry_after_s`, "
             f"не больше {otp.MAX_SENDS} SMS в час. 429 `otp_too_soon` — код отправлен недавно, 429 `otp_send_limit` — "
             "лимит SMS исчерпан; сколько ждать — `details.retry_after_s` и заголовок `Retry-After`. "
             "503 `sms_unavailable` — SMS сейчас не отправить (код не потрачен, лимит номера не уменьшился); если исчерпан "
             f"общий лимит SMS сервера — с `Retry-After`. {RATE}")
def phone_otp(req: PhoneOtpRequest, sms: SmsSender = Depends(get_sms), db: Session = Depends(get_session)) -> PhoneOtpResponse:
    expires, retry = otp.send_code(db, req.phone, sms)
    return PhoneOtpResponse(expires_in_s=expires, retry_after_s=retry)


@router.post("/phone/verify", response_model=AuthResponse, responses=responses(401, 429), dependencies=_limit("phone_verify"),
             description="Проверить код из SMS и войти; аккаунта с этим номером нет — он создаётся (`created: true`). "
             "Код одноразовый. 401 `code_expired` — код истёк, уже использован или не запрашивался; 401 `invalid_code` — "
             f"неверный код, `details.attempts_left` — сколько попыток осталось; после {otp.MAX_ATTEMPTS} неверных код "
             "гасится — 429 `too_many_attempts`, нужен новый код (`details.retry_after_s` — через сколько его можно запросить). "
             f"{RATE} {UPGRADE}")
def phone_verify(req: PhoneVerifyRequest, auth: Auth | None = Depends(optional_auth), db: Session = Depends(get_session)) -> AuthResponse:
    # Строка кода остаётся заблокированной до коммита: второй вход по тому же коду ждёт и получает code_expired.
    otp.check_code(db, req.phone, req.code)
    return _identity_login(db, "phone", req.phone, auth, req.device, phone=req.phone)


def _token_name(claims: dict[str, Any]) -> str | None:
    name = claims.get("name")
    if not isinstance(name, str):
        return None
    return name.strip()[:80] or None


@router.post("/oauth/{provider}", response_model=AuthResponse, responses=responses(401, 429, 503), dependencies=_limit("oauth"),
             description="Вход через Apple или Google по ID-токену, полученному на устройстве; аккаунта нет — он создаётся "
             "(`created: true`). Сервер проверяет подпись (ключи провайдера), `iss`, `aud` (client id нашего приложения), "
             "срок действия и `nonce`. `nonce` — исходная случайная строка, а провайдеру при входе передаётся её SHA-256 в hex: "
             "если nonce был у провайдера, без исходной строки токен не принимается. `display_name` — имя: Apple сообщает "
             "его приложению только при первом входе; у Google имя берётся из токена. E-mail из токена не сохраняется "
             "и аккаунты по нему не связываются. 401 `invalid_id_token` — токен не прошёл проверку (причина — в `message`); "
             f"503 `oauth_unavailable` — вход через провайдера не настроен или его ключи недоступны. {RATE} {UPGRADE}")
def oauth(provider: Literal["apple", "google"], req: OAuthRequest, auth: Auth | None = Depends(optional_auth),
          db: Session = Depends(get_session)) -> AuthResponse:
    claims = oidc.verify(provider, req.id_token, req.nonce)
    name = req.display_name or _token_name(claims)
    return _identity_login(db, provider, claims["sub"], auth, req.device, display_name=name)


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
