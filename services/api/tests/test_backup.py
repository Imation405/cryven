"""Резервные копии (A1.11): адрес → окружение pg_dump, хранение 14 дней, копия и восстановление на настоящей базе."""

import os
import shutil
import subprocess
from datetime import UTC, datetime, timedelta
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from app import backup
from app.backup import BackupError, file_name

from .conftest import DEVICE, TEST_DB, bearer, needs_db, new_guest

needs_pg = pytest.mark.skipif(not (shutil.which("pg_dump") and shutil.which("pg_restore")), reason="нет pg_dump/pg_restore в PATH")
NOW = datetime(2027, 1, 15, 3, 30, tzinfo=UTC)


def test_pg_env_socket_url() -> None:
    env = backup.pg_env("postgresql+psycopg://admin@/cryven_test?host=/run/pg&port=55432")
    assert {k: env.get(k) for k in ("PGHOST", "PGPORT", "PGUSER", "PGDATABASE", "PGPASSWORD")} == {
        "PGHOST": "/run/pg", "PGPORT": "55432", "PGUSER": "admin", "PGDATABASE": "cryven_test", "PGPASSWORD": None}


def test_pg_env_password_and_stray_pg_variables(monkeypatch: pytest.MonkeyPatch) -> None:
    for k, v in {"PGHOST": "elsewhere", "PGDATABASE": "other", "PGSERVICE": "x", "PGPASSWORD": "old"}.items():
        monkeypatch.setenv(k, v)
    env = backup.pg_env("postgresql+psycopg://cryven:s%40cret@127.0.0.1:5433/cryven?sslmode=require")
    assert {k: v for k, v in env.items() if k.startswith("PG")} == {
        "PGHOST": "127.0.0.1", "PGPORT": "5433", "PGUSER": "cryven", "PGPASSWORD": "s@cret", "PGDATABASE": "cryven", "PGSSLMODE": "require"}
    assert env["PATH"] == os.environ["PATH"]


@pytest.mark.parametrize(("url", "error"), [
    ("sqlite:///x.db", "не PostgreSQL"),
    ("postgresql+psycopg://u@h", "нет имени базы"),
    ("postgresql+psycopg://u@h/db?target_session_attrs=any", "target_session_attrs"),
    ("postgresql+psycopg://u@/db?host=/a&host=/b", "дважды"),
])
def test_pg_env_rejects(url: str, error: str) -> None:
    with pytest.raises(BackupError, match=error):
        backup.pg_env(url)


def test_expired_keeps_14_days() -> None:
    daily = [file_name("daily", NOW - timedelta(days=d)) for d in range(20)]
    stale_part = file_name("predeploy", NOW - timedelta(days=30)) + ".part"
    fresh_part = file_name("daily", NOW - timedelta(hours=1)) + ".part"
    foreign = ["notes.txt", "cryven-daily-garbage.dump", "cryven-Daily-20000101T000000Z.dump", "lumo-daily-20000101T000000Z.dump"]
    gone = backup.expired(daily + [stale_part, fresh_part] + foreign, NOW, 14, keep=daily[0])
    assert gone == sorted(daily[15:] + [stale_part])  # 0…14 дней — остаются (15 копий при ежедневном запуске)


def test_expired_never_removes_new_copy() -> None:
    old = file_name("daily", NOW - timedelta(days=100))
    assert backup.expired([old], NOW, 14, keep=old) == []


def test_file_name_is_utc() -> None:
    assert file_name("daily", datetime(2027, 1, 2, 8, 5, 9, tzinfo=UTC).astimezone()) == "cryven-daily-20270102T080509Z.dump"


def test_create_checks_arguments(tmp_path: Path) -> None:
    with pytest.raises(BackupError, match="метка"):
        backup.create("postgresql+psycopg://u@h/db", tmp_path, label="../x")
    with pytest.raises(BackupError, match="keep-days"):
        backup.create("postgresql+psycopg://u@h/db", tmp_path, keep_days=0)
    assert list(tmp_path.iterdir()) == []


def test_cli_without_database_url(monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str], tmp_path: Path) -> None:
    monkeypatch.delenv("CRYVEN_DATABASE_URL", raising=False)
    assert backup.main(["create", "--dir", str(tmp_path)]) == 1
    assert "CRYVEN_DATABASE_URL" in capsys.readouterr().err


# ——— На настоящей базе ———


def _contents(url: str) -> dict[str, list[tuple[Any, ...]]]:
    """Все строки всех таблиц — для сравнения «до копии» и «после восстановления»."""
    engine = create_engine(url)
    try:
        with engine.connect() as c:
            names = c.execute(text("select tablename from pg_tables where schemaname = 'public' order by 1")).scalars().all()
            return {t: sorted(map(tuple, c.execute(text(f'select * from "{t}"'))), key=repr) for t in names}
    finally:
        engine.dispose()


def _wipe(url: str) -> None:
    """Пустая база, как новая: после этого теста фикстура db снова применит миграции."""
    engine = create_engine(url)
    try:
        with engine.begin() as c:
            c.execute(text("drop schema public cascade"))
            c.execute(text("create schema public"))
    finally:
        engine.dispose()


@pytest.fixture
def wipes_db(db: Session) -> Iterator[None]:
    """Тест стирает базу. После него — снова пустая база (даже если тест упал посреди восстановления):
    следующий тест применит миграции с нуля, а не увидит полувосстановленную схему."""
    db.close()
    yield
    _wipe(TEST_DB or "")


def _fill(api: TestClient) -> dict[str, str]:
    guest = new_guest(api)
    r = api.post("/v1/auth/email/register", json={"email": "backup@example.com", "password": "secret-pass-1", "device": DEVICE})
    assert r.status_code == 201, r.text
    tokens = r.json()["tokens"]
    r = api.put("/v1/me/goals", headers=bearer(tokens), json={"goal": "ccna", "daily_minutes": 15, "level_estimate": 40})
    assert r.status_code == 200, r.text
    return {"guest": guest["access_token"], "user": tokens["access_token"], "refresh": tokens["refresh_token"]}


@needs_db
@needs_pg
def test_backup_and_restore_roundtrip(api: TestClient, wipes_db: None, tmp_path: Path) -> None:
    tokens = _fill(api)
    before = _contents(TEST_DB or "")
    assert sum(map(len, before.values())) > 5

    path = backup.create(TEST_DB or "", tmp_path / "copies", now=NOW)
    assert path.name == "cryven-daily-20270115T033000Z.dump"
    assert (path.stat().st_mode & 0o777, path.parent.stat().st_mode & 0o777) == (0o600, 0o700)
    assert sorted(os.listdir(path.parent)) == [path.name]

    _wipe(TEST_DB or "")
    assert _contents(TEST_DB or "") == {}
    res = backup.restore(TEST_DB or "", path)
    assert _contents(TEST_DB or "") == before
    assert (res.tables, res.rows) == (len(before), sum(map(len, before.values())))
    assert res.revision is not None and res.revision == res.head

    # Восстановленная база рабочая: старые токены действуют, refresh проходит
    assert api.get("/v1/me", headers={"Authorization": f"Bearer {tokens['user']}"}).json()["email"] == "backup@example.com"
    assert api.get("/v1/me", headers={"Authorization": f"Bearer {tokens['guest']}"}).status_code == 200
    assert api.post("/v1/auth/refresh", json={"refresh_token": tokens["refresh"]}).status_code == 200


@needs_db
@needs_pg
def test_restore_refuses_database_with_tables(api: TestClient, db: Session, tmp_path: Path) -> None:
    path = backup.create(TEST_DB or "", tmp_path, now=NOW)
    _fill(api)
    db.close()
    before = _contents(TEST_DB or "")
    with pytest.raises(BackupError, match="только в пустую"):
        backup.restore(TEST_DB or "", path)
    assert _contents(TEST_DB or "") == before


@needs_db
@needs_pg
def test_broken_copy_is_rejected_and_restore_is_atomic(api: TestClient, wipes_db: None, tmp_path: Path) -> None:
    _fill(api)
    path = backup.create(TEST_DB or "", tmp_path, now=NOW)
    cut = tmp_path / "cut.dump"
    cut.write_bytes(path.read_bytes()[:-100])  # оборван конец данных, оглавление цело
    assert subprocess.run(["pg_restore", "--list", str(cut)], capture_output=True).returncode == 0
    with pytest.raises(BackupError, match="pg_restore"):
        backup.verify(TEST_DB or "", cut)
    _wipe(TEST_DB or "")
    with pytest.raises(BackupError, match="pg_restore"):
        backup.restore(TEST_DB or "", cut)
    assert _contents(TEST_DB or "") == {}  # одна транзакция: ничего не осталось наполовину


@needs_db
@needs_pg
def test_rotation_after_successful_copy(db: Session, tmp_path: Path) -> None:
    keep = [file_name("daily", NOW - timedelta(days=d)) for d in (1, 14)] + ["notes.txt"]
    drop = [file_name("daily", NOW - timedelta(days=15)), file_name("predeploy", NOW - timedelta(days=40)) + ".part"]
    for name in keep + drop:
        (tmp_path / name).write_bytes(b"old")
    path = backup.create(TEST_DB or "", tmp_path, now=NOW)
    assert sorted(os.listdir(tmp_path)) == sorted(keep + [path.name])


@needs_db
@needs_pg
def test_failed_copy_keeps_old_ones(db: Session, tmp_path: Path) -> None:
    old = tmp_path / file_name("daily", NOW - timedelta(days=30))
    old.write_bytes(b"old")
    missing = make_url(TEST_DB or "").set(database="cryven_no_such_db").render_as_string(hide_password=False)
    with pytest.raises(BackupError, match="pg_dump"):
        backup.create(missing, tmp_path, now=NOW)
    assert os.listdir(tmp_path) == [old.name]  # ни .part, ни удалённых старых копий


@needs_db
@needs_pg
def test_copy_cut_short_is_not_kept(db: Session, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """pg_dump «успешно» записал неполный файл (кончилось место, сбой диска): копия не сохраняется, старые целы."""
    old = tmp_path / file_name("daily", NOW - timedelta(days=30))
    old.write_bytes(b"old")
    run = backup._run

    def dump_then_cut(cmd: list[str], env: dict[str, str]) -> None:
        run(cmd, env)
        if cmd[0] == "pg_dump":
            f = Path(cmd[cmd.index("--file") + 1])
            f.write_bytes(f.read_bytes()[:-100])

    monkeypatch.setattr(backup, "_run", dump_then_cut)
    with pytest.raises(BackupError, match="pg_restore"):
        backup.create(TEST_DB or "", tmp_path, now=NOW)
    assert os.listdir(tmp_path) == [old.name]


@needs_db
@needs_pg
def test_second_copy_at_the_same_moment(db: Session, tmp_path: Path) -> None:
    backup.create(TEST_DB or "", tmp_path, now=NOW)
    with pytest.raises(BackupError, match="уже есть"):
        backup.create(TEST_DB or "", tmp_path, now=NOW)
    (tmp_path / (file_name("daily", NOW + timedelta(seconds=1)) + ".part")).write_bytes(b"")
    with pytest.raises(BackupError, match="ещё пишется"):
        backup.create(TEST_DB or "", tmp_path, now=NOW + timedelta(seconds=1))
    assert len(os.listdir(tmp_path)) == 2


@needs_db
@needs_pg
def test_cli(wipes_db: None, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]) -> None:
    monkeypatch.setenv("CRYVEN_BACKUP_DIR", str(tmp_path))
    assert backup.main(["create", "--label", "predeploy"]) == 0
    out = capsys.readouterr().out
    [name] = os.listdir(tmp_path)
    assert name.startswith("cryven-predeploy-") and name in out and "байт" in out
    assert backup.main(["restore", str(tmp_path / name)]) == 1
    assert "только в пустую" in capsys.readouterr().err
    _wipe(TEST_DB or "")
    assert backup.main(["restore", str(tmp_path / name)]) == 0
    assert "— последняя" in capsys.readouterr().out
