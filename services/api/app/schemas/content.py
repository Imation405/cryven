"""Опубликованный контент (ТЗ 3.2–3.4, 5 «Контент как данные»).

Формат самого контента — TypeScript-типы `@cryven/content-schema` и `@cryven/netsim` (раздел 3
`docs/CONTRACTS.md`); здесь только конверты. API отдаёт тот же JSON, что лежит в `content/`.
"""

from datetime import datetime
from typing import Any

from pydantic import Field

from .common import Locale, Model, Slug, ts_type

CS = "@cryven/content-schema"


class ContentRef(Model):
    id: Slug
    version: int = Field(ge=1)


class Manifest(Model):
    """Что опубликовано. Клиент сравнивает с кешем и докачивает изменившееся."""

    content_version: str = Field(description="Номер релиза контента; меняется при любом изменении, в т.ч. текстов", examples=["12"])
    published_at: datetime
    tracks: list[ContentRef]
    lessons: list[ContentRef]
    scenarios: list[ContentRef]
    questions: list[ContentRef]
    decks: list[ContentRef]
    glossary_version: int
    i18n: dict[Locale, int] = Field(description="Версия текстов по языкам (для `GET /i18n/{locale}?since=`)")


class LessonSummary(Model):
    id: Slug
    title_key: str
    est_minutes: int
    is_free: bool
    objectives: list[str] = Field(examples=[["basics:2.1"]])


class TrackSummary(Model):
    id: Slug
    title_key: str
    description_key: str
    vendor: str
    is_free: bool
    lesson_count: int
    version: int


class TrackDetail(Model):
    track: dict[str, Any] = ts_type(f"{CS}#Track", "Трек: цели программы и модули с id уроков по порядку")
    lessons: dict[str, LessonSummary] = Field(description="Краткие данные уроков трека для экрана «Путь», по id")
    version: int


class LessonResponse(Model):
    lesson: dict[str, Any] = ts_type(f"{CS}#Lesson", "Урок с блоками")
    version: int


class ScenarioResponse(Model):
    """Сценарий целиком: симуляцию клиент считает сам — `simulate(topology, scenario)`."""

    meta: dict[str, Any] = ts_type(f"{CS}#ScenarioMeta", "Описание сценария")
    topology: dict[str, Any] = ts_type("@cryven/netsim#Topology", "Топология")
    scenario: dict[str, Any] = ts_type("@cryven/netsim#Scenario", "Конфигурации и действия")
    version: int


class ContentBundle(Model):
    """Весь опубликованный контент одним ответом — для офлайн-кеша."""

    content_version: str = Field(examples=["12"])
    tracks: list[dict[str, Any]] = ts_type(f"{CS}#Track[]", "Треки")
    lessons: list[dict[str, Any]] = ts_type(f"{CS}#Lesson[]", "Уроки")
    questions: list[dict[str, Any]] = ts_type(f"{CS}#Question[]", "Вопросы уроков и тестов по модулю (с ответами — проверка на клиенте)")
    decks: list[dict[str, Any]] = ts_type(f"{CS}#Deck[]", "Колоды карточек")
    glossary: dict[str, Any] = ts_type(f"{CS}#Glossary", "Глоссарий")
    scenarios: list[ScenarioResponse]


class I18nResponse(Model):
    locale: Locale
    version: int
    full: bool = Field(description="true — все строки; false — только изменённые после `since`")
    strings: dict[str, str] = Field(description="Ключ → текст (Markdown)", examples=[{"les.arp-basics.title": "ARP: как узнать MAC-адрес по IP"}])
    removed: list[str] = Field(description="Удалённые ключи (при `since`)")
