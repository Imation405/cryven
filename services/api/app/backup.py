"""Резервные копии базы (A1.11; ТЗ 4: ежедневно, хранение 14 дней).

    python -m app.backup create [--dir DIR] [--keep-days 14] [--label daily]
    python -m app.backup restore FILE

create — pg_dump во временный файл `.part`, проверка (архив читается целиком), переименование
в `cryven-<метка>-<время UTC>.dump` (файл 600, новая папка 700), затем удаление копий старше `--keep-days`.
Если копия не удалась, старые не трогаются.

restore — только в пустую базу: в базе с таблицами команда отказывается работать, чтобы не затереть рабочую.
pg_restore идёт одной транзакцией — при ошибке база остаётся пустой.

Адрес базы — CRYVEN_DATABASE_URL (для restore — тоже: чтобы восстановить в другую базу, задать его только этой
команде). Пароль передаётся pg_dump через окружение (PGPASSWORD), а не в аргументах — их видят все
пользователи машины. Посторонние PG* из окружения не используются: копия берётся ровно из базы по адресу.
"""

import argparse
import os
import re
import subprocess
import sys
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from .config import get_settings

DEFAULT_DIR = "/var/backups/cryven"
KEEP_DAYS = 14
STAMP = "%Y%m%dT%H%M%SZ"
NAME = re.compile(r"^cryven-(?P<label>[a-z0-9]+)-(?P<ts>\d{8}T\d{6}Z)\.dump(\.part)?$")
ALEMBIC_INI = Path(__file__).resolve().parents[1] / "alembic.ini"
# Параметры адреса, которые понимает и SQLAlchemy, и libpq; с другими копия могла бы уйти не туда — отказ.
QUERY_ENV = {"host": "PGHOST", "port": "PGPORT", "sslmode": "PGSSLMODE"}


class BackupError(Exception):
    pass


def pg_env(url: str) -> dict[str, str]:
    """Окружение для pg_dump/pg_restore из адреса SQLAlchemy (`postgresql+psycopg://…`)."""
    u = make_url(url)
    if u.get_backend_name() != "postgresql":
        raise BackupError(f"не PostgreSQL: {u.drivername}")
    unknown = sorted(set(u.query) - set(QUERY_ENV))
    if unknown:
        raise BackupError(f"неизвестные параметры в адресе базы: {', '.join(unknown)}")
    if not u.database:
        raise BackupError("в адресе базы нет имени базы")
    env = {k: v for k, v in os.environ.items() if not k.startswith("PG")}
    values: dict[str, object] = {"PGHOST": u.host, "PGPORT": u.port, "PGUSER": u.username, "PGPASSWORD": u.password, "PGDATABASE": u.database}
    for k, v in u.query.items():
        if not isinstance(v, str):
            raise BackupError(f"параметр {k} в адресе базы задан дважды")
        values[QUERY_ENV[k]] = v
    env |= {k: str(v) for k, v in values.items() if v not in (None, "")}
    return env


def _run(cmd: list[str], env: dict[str, str]) -> None:
    try:
        r = subprocess.run(cmd, env=env, capture_output=True, text=True, check=False)
    except FileNotFoundError:
        raise BackupError(f"{cmd[0]} не найден (нужен клиент PostgreSQL той же версии, что сервер, или новее)") from None
    if r.returncode != 0:
        raise BackupError(f"{cmd[0]}: {r.stderr.strip() or f'код выхода {r.returncode}'}")


def file_name(label: str, at: datetime) -> str:
    return f"cryven-{label}-{at.astimezone(UTC).strftime(STAMP)}.dump"


def expired(names: Iterable[str], now: datetime, keep_days: int, keep: str) -> list[str]:
    """Наши копии (и недописанные `.part`) старше keep_days. `keep` — только что сделанная копия:
    её не удаляем, даже если часы ушли вперёд. Чужие файлы в папке не трогаем."""
    limit = now - timedelta(days=keep_days)
    old = []
    for name in names:
        m = NAME.match(name)
        if m and name != keep and datetime.strptime(m["ts"], STAMP).replace(tzinfo=UTC) < limit:
            old.append(name)
    return sorted(old)


def verify(url: str, path: Path) -> None:
    """Архив читается целиком: pg_restore разворачивает его в SQL «в никуда» (--list читает только оглавление)."""
    _run(["pg_restore", "--file", os.devnull, str(path)], pg_env(url))


def create(url: str, directory: Path, label: str = "daily", keep_days: int = KEEP_DAYS, now: datetime | None = None) -> Path:
    if not re.fullmatch(r"[a-z0-9]+", label):
        raise BackupError(f"метка — только латинские буквы и цифры: {label!r}")
    if keep_days < 1:
        raise BackupError("--keep-days должен быть ≥ 1")
    now = now or datetime.now(UTC)
    env = pg_env(url)
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    final = directory / file_name(label, now)
    part = final.with_name(final.name + ".part")
    if final.exists():
        raise BackupError(f"{final} уже есть")
    try:
        part.touch(mode=0o600, exist_ok=False)  # заодно защита от двух копий одновременно
    except FileExistsError:
        raise BackupError(f"{part} уже есть — другая копия ещё пишется?") from None
    try:
        _run(["pg_dump", "--format", "custom", "--file", str(part)], env)  # pg_dump сам делает fsync
        verify(url, part)
        part.rename(final)
    except BaseException:
        part.unlink(missing_ok=True)
        raise
    for name in expired(os.listdir(directory), now, keep_days, keep=final.name):
        (directory / name).unlink(missing_ok=True)
    return final


@dataclass(frozen=True)
class Restored:
    database: str
    tables: int
    rows: int
    revision: str | None
    head: str | None


def _user_tables(url: str) -> list[tuple[str, str]]:
    engine = create_engine(url)
    try:
        with engine.connect() as c:
            sql = "select schemaname, tablename from pg_tables where schemaname not in ('pg_catalog', 'information_schema') order by 1, 2"
            return [(r[0], r[1]) for r in c.execute(text(sql))]
    finally:
        engine.dispose()


def restore(url: str, path: Path) -> Restored:
    env = pg_env(url)
    if not path.is_file():
        raise BackupError(f"нет файла {path}")
    tables = _user_tables(url)
    if tables:
        raise BackupError(f"в базе {env['PGDATABASE']} уже есть таблицы ({len(tables)}): восстанавливать можно только в пустую")
    _run(["pg_restore", "--no-owner", "--no-privileges", "--exit-on-error", "--single-transaction",
          "--dbname", env["PGDATABASE"], str(path)], env)
    engine = create_engine(url)
    try:
        with engine.connect() as c:
            tables = _user_tables(url)
            rows = sum(c.execute(text(f'select count(*) from "{s}"."{t}"')).scalar_one() for s, t in tables)
            revision = c.execute(text("select version_num from alembic_version")).scalar() if ("public", "alembic_version") in tables else None
    finally:
        engine.dispose()
    head = ScriptDirectory.from_config(Config(str(ALEMBIC_INI))).get_current_head()
    return Restored(env["PGDATABASE"], len(tables), rows, revision, head)


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="python -m app.backup", description="Резервные копии базы Cryven (адрес — CRYVEN_DATABASE_URL)")
    sub = p.add_subparsers(dest="command", required=True)
    c = sub.add_parser("create", help="сделать копию и удалить старые")
    c.add_argument("--dir", type=Path, default=Path(os.environ.get("CRYVEN_BACKUP_DIR") or DEFAULT_DIR),
                   help=f"папка копий (CRYVEN_BACKUP_DIR, по умолчанию {DEFAULT_DIR})")
    c.add_argument("--keep-days", type=int, default=KEEP_DAYS, help=f"сколько дней хранить (по умолчанию {KEEP_DAYS})")
    c.add_argument("--label", default="daily", help="метка в имени файла: daily, predeploy…")
    r = sub.add_parser("restore", help="восстановить копию в пустую базу")
    r.add_argument("file", type=Path)
    a = p.parse_args(argv)
    url = get_settings().database_url
    try:
        if url is None:
            raise BackupError("не задан CRYVEN_DATABASE_URL")
        if a.command == "create":
            path = create(url, a.dir, a.label, a.keep_days)
            print(f"{path} ({path.stat().st_size} байт)")
        else:
            res = restore(url, a.file)
            state = "последняя" if res.revision == res.head else f"не последняя ({res.head}) — выполнить alembic upgrade head"
            print(f"восстановлено в {res.database}: таблиц {res.tables}, строк {res.rows}; миграция {res.revision} — {state}")
    except BackupError as e:
        print(f"ошибка: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
