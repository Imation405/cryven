"""Вход (ТЗ 3.1). Реализация — A1.5."""

from typing import Literal

from fastapi import APIRouter, Depends, Response

from ..errors import not_implemented, responses
from ..schemas.auth import (
    AuthResponse, EmailLoginRequest, EmailRegisterRequest, GuestRequest, LogoutRequest, OAuthRequest,
    PhoneOtpRequest, PhoneOtpResponse, PhoneVerifyRequest, RefreshRequest, TokenPair,
)
from .common import Credentials, bearer, planned

router = APIRouter(prefix="/v1/auth", tags=["вход"])
T = "A1.5"

UPGRADE = (
    "Если запрос пришёл с токеном гостя, способ входа привязывается к гостевому аккаунту — прогресс сохраняется. "
    "Если такой аккаунт уже есть, вход выполняется в него, а прогресс гостя переносится (`merged_guest: true`)."
)


@router.post("/guest", status_code=201, response_model=AuthResponse, responses=responses(429, 501),
             **planned(T, "Гостевой аккаунт: можно учиться без регистрации, прогресс перенесётся при входе."))
def guest(req: GuestRequest) -> AuthResponse:
    raise not_implemented(T)


@router.post("/email/register", status_code=201, response_model=AuthResponse, responses=responses(409, 429, 501),
             **planned(T, f"Регистрация по e-mail и паролю (пароль хранится как хеш argon2). {UPGRADE}"))
def email_register(req: EmailRegisterRequest, cred: Credentials = Depends(bearer)) -> AuthResponse:
    raise not_implemented(T)


@router.post("/email/login", response_model=AuthResponse, responses=responses(401, 429, 501),
             **planned(T, f"Вход по e-mail и паролю. {UPGRADE}"))
def email_login(req: EmailLoginRequest, cred: Credentials = Depends(bearer)) -> AuthResponse:
    raise not_implemented(T)


@router.post("/phone/otp", status_code=202, response_model=PhoneOtpResponse, responses=responses(429, 501),
             **planned(T, "Отправить SMS с кодом. Повторно — не раньше `retry_after_s`."))
def phone_otp(req: PhoneOtpRequest) -> PhoneOtpResponse:
    raise not_implemented(T)


@router.post("/phone/verify", response_model=AuthResponse, responses=responses(401, 429, 501),
             **planned(T, f"Проверить код из SMS и войти (аккаунт создаётся при первом входе). {UPGRADE}"))
def phone_verify(req: PhoneVerifyRequest, cred: Credentials = Depends(bearer)) -> AuthResponse:
    raise not_implemented(T)


@router.post("/oauth/{provider}", response_model=AuthResponse, responses=responses(401, 501),
             **planned(T, f"Вход через Apple или Google по ID-токену с устройства. {UPGRADE}"))
def oauth(provider: Literal["apple", "google"], req: OAuthRequest, cred: Credentials = Depends(bearer)) -> AuthResponse:
    raise not_implemented(T)


@router.post("/refresh", response_model=TokenPair, responses=responses(401, 501),
             **planned(T, "Новая пара токенов. Refresh-токен одноразовый: повторное использование старого отзывает сессию."))
def refresh(req: RefreshRequest) -> TokenPair:
    raise not_implemented(T)


@router.post("/logout", status_code=204, response_class=Response, responses=responses(501),
             **planned(T, "Отозвать refresh-токен этого устройства."))
def logout(req: LogoutRequest) -> Response:
    raise not_implemented(T)
