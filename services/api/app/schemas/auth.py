"""Вход и токены (ТЗ 3.1, 7.2)."""

from typing import Annotated, Literal

from pydantic import Field

from .common import Model
from .me import User

Platform = Literal["ios", "android", "web"]
Email = Annotated[str, Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=254, examples=["learner@example.com"])]
Phone = Annotated[str, Field(pattern=r"^\+[1-9]\d{6,14}$", description="Номер в формате E.164", examples=["+998901234567"])]
Password = Annotated[str, Field(min_length=8, max_length=128)]
DisplayName = Annotated[str, Field(min_length=1, max_length=80)]


class DeviceInfo(Model):
    platform: Platform
    app_version: str = Field(max_length=20, examples=["1.0.0"])


class GuestRequest(Model):
    device: DeviceInfo


class EmailRegisterRequest(Model):
    email: Email
    password: Password
    display_name: DisplayName | None = None
    device: DeviceInfo


class EmailLoginRequest(Model):
    email: Email
    password: Password
    device: DeviceInfo


class PhoneOtpRequest(Model):
    phone: Phone


class PhoneOtpResponse(Model):
    expires_in_s: int = Field(description="Сколько секунд действует код", examples=[300])
    retry_after_s: int = Field(description="Через сколько секунд можно запросить код снова", examples=[60])


class PhoneVerifyRequest(Model):
    phone: Phone
    code: str = Field(pattern=r"^\d{4,8}$", examples=["123456"])
    device: DeviceInfo


class OAuthRequest(Model):
    id_token: str = Field(max_length=8192, description="ID-токен от Apple или Google, полученный на устройстве")
    nonce: str | None = Field(default=None, min_length=1, max_length=256,
                              description="Исходная строка nonce, если он использовался при входе; провайдеру передаётся её "
                              "SHA-256 в hex (в токене — этот хеш)")
    display_name: DisplayName | None = Field(default=None, description="Имя: Apple сообщает его только при первом входе")
    device: DeviceInfo


class RefreshRequest(Model):
    refresh_token: str


class LogoutRequest(Model):
    refresh_token: str


class TokenPair(Model):
    token_type: Literal["Bearer"] = "Bearer"
    access_token: str = Field(description="Короткоживущий токен для заголовка `Authorization: Bearer …`")
    access_expires_in_s: int = Field(examples=[900])
    refresh_token: str = Field(description="Одноразовый: при обновлении выдаётся новый, старый перестаёт действовать")
    refresh_expires_in_s: int = Field(examples=[15552000])


class AuthResponse(Model):
    tokens: TokenPair
    user: User
    created: bool = Field(description="Создан новый аккаунт")
    merged_guest: bool = Field(description="Прогресс гостя перенесён в этот аккаунт")
