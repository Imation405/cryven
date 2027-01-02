"""Импорт пакета контента в БД.

    npm run content:bundle                                       # проверка content/ и сборка dist/content-bundle.json
    python -m app.content_import ../../dist/content-bundle.json  # из services/api; --drafts — с черновиками

В БД попадает то, что API будет отдавать, — уже отфильтрованное:
- без --drafts — только опубликованное (status published), с --drafts — ещё draft и review (для разработки);
  архивные треки не попадают никогда;
- урок виден, только если он в видимом треке; из модулей трека убираются невидимые уроки, пустые модули — целиком;
- вопрос и колода видны вместе со своим треком; глоссарий — всегда;
- видимый урок не может ссылаться на невидимый сценарий, вопрос или карточку — тогда импорт отменяется целиком;
- текст виден, если на него ссылается видимый материал (любое поле `*_key`) или не ссылается ни один материал
  пакета (общие строки); строки только невидимых материалов — черновиков, скрытых треков — в API не попадают.

Идемпотентно: единица контента получает новую версию, только если изменилось то, что отдаёт API.
Если не изменилось ничего (включая тексты), релиз не создаётся и база не меняется.
"""

import argparse
import hashlib
import json
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict
from sqlalchemy import func, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from .config import get_settings
from .content_store import latest_versions
from .db import engine_for
from .models import ContentRelease, ContentText, ContentVersion

Json = dict[str, Any]
Key = tuple[str, str]  # (kind, slug)


class Bundle(BaseModel):
    """Конверт пакета (формат — `ContentBundleFile` в @cryven/content-schema). Содержимое уже проверил checkContent."""

    model_config = ConfigDict(extra="forbid")
    format: Literal[1]
    tracks: list[Json]
    lessons: list[Json]
    questions: list[Json]
    decks: list[Json]
    glossary: Json
    scenarios: list[Json]
    texts: dict[str, dict[str, str]]
    media: list[str]


class ImportRejected(Exception):
    def __init__(self, problems: list[str]):
        super().__init__("; ".join(problems))
        self.problems = problems


@dataclass
class ImportStats:
    release: int | None = None
    added: int = 0
    changed: int = 0
    removed: int = 0
    unchanged: int = 0
    texts: dict[str, int] = field(default_factory=dict)  # язык → изменённых и удалённых строк

    def summary(self) -> Json:
        return {"added": self.added, "changed": self.changed, "removed": self.removed, "unchanged": self.unchanged, "texts": self.texts}


PUBLISHED = frozenset({"published"})
WITH_DRAFTS = PUBLISHED | {"draft", "review"}


def served_items(b: Bundle, drafts: bool) -> dict[Key, Json]:
    """Что отдаёт API: (kind, slug) → JSON. Бросает ImportRejected, если видимое ссылается на невидимое."""
    ok = WITH_DRAFTS if drafts else PUBLISHED
    tracks = {t["id"]: t for t in b.tracks if t["status"] in ok}
    in_track = {lid for t in tracks.values() for m in t["modules"] for lid in m["lessons"]}
    lessons = {x["id"]: x for x in b.lessons if x.get("status", "published") in ok and x["id"] in in_track}
    questions = {q["id"]: q for q in b.questions if q.get("status", "published") in ok and q["track"] in tracks}
    decks = {d["id"]: d for d in b.decks if d.get("track") is None or d["track"] in tracks}
    scenarios = {s["meta"]["id"]: s for s in b.scenarios if s["meta"].get("status", "published") in ok}
    cards = {c["id"] for d in decks.values() for c in d["cards"]}

    problems = []
    for lesson in lessons.values():
        for i, blk in enumerate(lesson["blocks"]):
            refs = [("сценарий", blk["scenario"], scenarios)] if "scenario" in blk else []
            refs += [("вопрос", q, questions) for q in blk.get("questions", [])]
            refs += [("карточка", c, cards) for c in blk.get("cards", [])]
            problems += [f"урок {lesson['id']}, блок {i}: {what} {ref} не опубликован" for what, ref, pool in refs if ref not in pool]
    if problems:
        raise ImportRejected(problems)

    items: dict[Key, Json] = {}
    for tid, t in tracks.items():
        modules = [{**m, "lessons": [x for x in m["lessons"] if x in lessons]} for m in t["modules"]]
        items["track", tid] = {**t, "modules": [m for m in modules if m["lessons"]]}
    items |= {("lesson", k): v for k, v in lessons.items()}
    items |= {("question", k): v for k, v in questions.items()}
    items |= {("deck", k): v for k, v in decks.items()}
    items |= {("scenario", k): v for k, v in scenarios.items()}
    items["glossary", "glossary"] = b.glossary
    return items


def text_refs(data: Any, out: set[str] | None = None) -> set[str]:
    """Ключи текстов, на которые ссылается JSON контента: значения всех полей `*_key` (так устроен формат v1 —
    checkContent проверяет каждое такое поле по текстам)."""
    out = set() if out is None else out
    if isinstance(data, dict):
        for k, v in data.items():
            if k.endswith("_key") and isinstance(v, str):
                out.add(v)
            else:
                text_refs(v, out)
    elif isinstance(data, list):
        for v in data:
            text_refs(v, out)
    return out


def served_texts(b: Bundle, items: dict[Key, Json]) -> dict[str, dict[str, str]]:
    """Тексты, которые отдаёт API: видимых материалов и общие (ни к одному материалу не привязанные)."""
    visible = text_refs(list(items.values()))
    anywhere = text_refs([b.tracks, b.lessons, b.questions, b.decks, b.scenarios, b.glossary])
    return {loc: {k: v for k, v in strings.items() if k in visible or k not in anywhere} for loc, strings in b.texts.items()}


def content_hash(data: Json) -> str:
    return hashlib.sha256(json.dumps(data, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()


def import_bundle(session: Session, bundle: Bundle, drafts: bool = False) -> ImportStats:
    """Применяет пакет в текущей транзакции сессии (commit — за вызывающим)."""
    items = served_items(bundle, drafts)
    session.execute(text("LOCK TABLE content_releases IN EXCLUSIVE MODE"))  # два импорта одновременно не идут

    cur = {
        (r.kind, r.slug): (r.version, r.hash)
        for r in session.execute(latest_versions(ContentVersion.kind, ContentVersion.slug, ContentVersion.version, ContentVersion.hash))
    }
    stats = ImportStats()
    rows: list[Json] = []
    for key, data in items.items():
        h = content_hash(data)
        version, old = cur.get(key, (0, None))
        if old == h:
            stats.unchanged += 1
            continue
        if old is None:
            stats.added += 1
        else:
            stats.changed += 1
        rows.append({"kind": key[0], "slug": key[1], "version": version + 1, "hash": h, "data": data})
    for key, (version, old) in cur.items():
        if old is not None and key not in items:
            stats.removed += 1
            rows.append({"kind": key[0], "slug": key[1], "version": version + 1, "hash": None, "data": None})

    text_rows = _text_changes(session, served_texts(bundle, items), stats)
    if not rows and not text_rows:
        return stats

    release = ContentRelease(drafts=drafts, stats=stats.summary())
    session.add(release)
    session.flush()
    stats.release = release.id
    if rows:
        session.execute(insert(ContentVersion), [{**r, "release_id": release.id} for r in rows])
    if text_rows:
        stmt = insert(ContentText).values(text_rows)
        session.execute(stmt.on_conflict_do_update(index_elements=["locale", "key"], set_={"version": stmt.excluded.version, "text": stmt.excluded.text}))
    return stats


def _text_changes(session: Session, texts: dict[str, dict[str, str]], stats: ImportStats) -> list[Json]:
    cur: dict[str, dict[str, str | None]] = {}
    for r in session.execute(select(ContentText.locale, ContentText.key, ContentText.text)):
        cur.setdefault(r.locale, {})[r.key] = r.text
    versions = {loc: v for loc, v in session.execute(select(ContentText.locale, func.max(ContentText.version)).group_by(ContentText.locale))}
    rows: list[Json] = []
    for locale in sorted(set(texts) | set(cur)):
        new, old = texts.get(locale, {}), cur.get(locale, {})
        changed = [(k, v) for k, v in new.items() if old.get(k) != v]
        changed += [(k, None) for k, v in old.items() if v is not None and k not in new]
        if changed:
            v = versions.get(locale, 0) + 1
            rows += [{"locale": locale, "key": k, "version": v, "text": t} for k, t in changed]
            stats.texts[locale] = len(changed)
    return rows


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="python -m app.content_import", description="Импорт пакета контента в БД")
    p.add_argument("bundle", type=Path, help="файл от npm run content:bundle")
    p.add_argument("--drafts", action="store_true", help="импортировать и черновики (только для разработки)")
    args = p.parse_args(argv)
    url = get_settings().database_url
    if not url:
        print("Не задан CRYVEN_DATABASE_URL (пример — services/api/.env.example)", file=sys.stderr)
        return 2
    bundle = Bundle.model_validate_json(args.bundle.read_bytes())
    try:
        with Session(engine_for(url)) as session, session.begin():
            stats = import_bundle(session, bundle, drafts=args.drafts)
    except ImportRejected as e:
        print("Импорт отменён:", *e.problems, sep="\n  ", file=sys.stderr)
        return 1
    where = f"релиз {stats.release}" if stats.release else "изменений нет, релиз не создан"
    print(f"{where}: {json.dumps(stats.summary(), ensure_ascii=False)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
