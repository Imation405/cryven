"""Чтение опубликованного контента. Текущий релиз целиком держится в памяти процесса и перечитывается,
когда появляется новый (контента немного: сотни единиц)."""

from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import Select, func, select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.orm import Session

from .errors import ApiError
from .models import ContentRelease, ContentText, ContentVersion


@dataclass(frozen=True)
class Item:
    version: int
    data: dict[str, Any]


@dataclass(frozen=True)
class Snapshot:
    release: int
    published_at: datetime
    items: dict[str, dict[str, Item]]  # kind → slug → текущая версия
    i18n: dict[str, int]  # язык → версия текстов

    def all(self, kind: str) -> list[tuple[str, Item]]:
        return sorted(self.items.get(kind, {}).items())

    def get(self, kind: str, slug: str) -> Item:
        item = self.items.get(kind, {}).get(slug)
        if item is None:
            raise ApiError(404, "not_found", f"{kind} {slug} не найден")
        return item


_cache: dict[str, Snapshot] = {}


def latest_versions(*cols: Any) -> Select[Any]:
    """Последняя версия каждой единицы контента, включая снятые с публикации (data = NULL)."""
    return (
        select(*cols)
        .ext(distinct_on(ContentVersion.kind, ContentVersion.slug))
        .order_by(ContentVersion.kind, ContentVersion.slug, ContentVersion.version.desc())
    )


def snapshot(session: Session) -> Snapshot:
    last = session.execute(select(ContentRelease.id, ContentRelease.created_at).order_by(ContentRelease.id.desc()).limit(1)).first()
    if last is None:
        raise ApiError(503, "content_unavailable", "Контент ещё не импортирован (python -m app.content_import)")
    key = str(session.get_bind().url)
    cached = _cache.get(key)
    if cached and (cached.release, cached.published_at) == (last.id, last.created_at):
        return cached
    items: dict[str, dict[str, Item]] = {}
    for r in session.execute(latest_versions(ContentVersion.kind, ContentVersion.slug, ContentVersion.version, ContentVersion.data)):
        if r.data is not None:
            items.setdefault(r.kind, {})[r.slug] = Item(r.version, r.data)
    i18n = {loc: v for loc, v in session.execute(select(ContentText.locale, func.max(ContentText.version)).group_by(ContentText.locale))}
    snap = Snapshot(release=last.id, published_at=last.created_at, items=items, i18n=i18n)
    _cache[key] = snap
    return snap


def texts(session: Session, locale: str, since: int | None) -> tuple[int, bool, dict[str, str], list[str]]:
    """(версия, полный ли ответ, строки, удалённые ключи). since новее базы — отдаём всё заново."""
    version = session.scalar(select(func.max(ContentText.version)).where(ContentText.locale == locale)) or 0
    q = select(ContentText.key, ContentText.text).where(ContentText.locale == locale).order_by(ContentText.key)
    full = since is None or since > version
    if full:
        rows = session.execute(q.where(ContentText.text.is_not(None))).all()
    else:
        rows = session.execute(q.where(ContentText.version > since)).all()
    strings = {r.key: r.text for r in rows if r.text is not None}
    removed = [r.key for r in rows if r.text is None]
    return version, full, strings, removed
