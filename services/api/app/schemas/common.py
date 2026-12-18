"""Общие типы контракта: базовая модель, id контента, формат ошибки."""

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class Model(BaseModel):
    """Строгая модель: лишние поля во входящем JSON — ошибка (опечатка не пройдёт молча)."""

    model_config = ConfigDict(extra="forbid")


Slug = Annotated[
    str,
    Field(pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$", max_length=80, description="Строковый id контента (slug)", examples=["arp-basics"]),
]
Locale = Literal["ru", "uz", "en"]


def ts_type(ref: str, description: str) -> Any:
    """JSON-объект, формат которого задан TypeScript-типом пакета A (единый источник правды)."""
    return Field(description=f"{description}. Тип: `{ref}`.", json_schema_extra={"x-ts-type": ref})


class ErrorBody(Model):
    code: str = Field(description="Машиночитаемый код", examples=["not_implemented"])
    message: str = Field(description="Пояснение для разработчика (не для показа пользователю)")
    details: dict[str, Any] | None = None


class ErrorResponse(Model):
    """Любая ошибка API: `{"error": {"code", "message", "details?"}}`."""

    error: ErrorBody
