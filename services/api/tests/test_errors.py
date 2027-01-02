"""Необработанные ошибки: 500 в общем формате ошибок, в логе — без значений (ТЗ 4: логи без персональных данных)."""

import logging
from collections.abc import Iterator

import pytest
from fastapi.responses import StreamingResponse
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.db import engine_for
from app.main import create_app
from app.routers import health

from .conftest import TEST_DB, needs_db

EMAIL = "anya@example.com"


@pytest.fixture
def boom(monkeypatch: pytest.MonkeyPatch) -> TestClient:
    """Приложение как боевое (create_app) плюс маршруты, которые падают."""
    monkeypatch.delenv("CRYVEN_DATABASE_URL", raising=False)
    a = create_app()

    @a.get("/boom/value")
    def value() -> None:
        raise ValueError(f"нет пользователя {EMAIL}")

    @a.get("/boom/unique")
    def unique() -> None:
        with engine_for(TEST_DB or "").connect() as c:
            c.execute(text("create temp table t (email text unique)"))
            for _ in range(2):
                c.execute(text("insert into t values (:email)"), {"email": EMAIL})

    @a.get("/boom/stream")
    def stream() -> StreamingResponse:
        def chunks() -> Iterator[bytes]:
            yield b"["
            raise ValueError(EMAIL)
        return StreamingResponse(chunks())

    return TestClient(a)  # raise_server_exceptions: дошло бы исключение до uvicorn — тест бы упал здесь


def logged(caplog: pytest.LogCaptureFixture) -> str:
    [rec] = [r for r in caplog.records if r.name == "cryven.errors"]
    assert rec.levelno == logging.ERROR
    return rec.getMessage()


def test_unhandled_error_is_json_500(boom: TestClient, caplog: pytest.LogCaptureFixture) -> None:
    r = boom.get(f"/boom/value?email={EMAIL}")
    assert r.status_code == 500
    assert r.json() == {"error": {"code": "internal_error", "message": "Внутренняя ошибка сервера, повторите позже"}}
    line = logged(caplog)
    assert line.startswith("500 GET /boom/value: ValueError; где: test_errors.py:")
    assert EMAIL not in line and "errors.py:" not in line.replace("test_errors.py:", "")


@needs_db
def test_database_error_logged_without_values(boom: TestClient, caplog: pytest.LogCaptureFixture) -> None:
    """PostgreSQL кладёт значение в текст ошибки (`Key (email)=(anya@…) already exists`) — в лог он не попадает."""
    assert boom.get("/boom/unique").status_code == 500
    line = logged(caplog)
    assert "IntegrityError ← UniqueViolation; SQLSTATE 23505, таблица t, ограничение t_email_key; SQL: insert into t values (%(email)s)" in line
    assert EMAIL not in line


def test_error_after_response_started(boom: TestClient, caplog: pytest.LogCaptureFixture) -> None:
    """Ответ уже пошёл — 500 не отправить; uvicorn получает исключение без исходного текста."""
    with pytest.raises(RuntimeError, match="ответ прерван") as e:
        boom.get("/boom/stream")
    assert e.value.__suppress_context__ and e.value.__cause__ is None
    assert EMAIL not in logged(caplog)


def test_api_errors_unchanged(boom: TestClient, caplog: pytest.LogCaptureFixture) -> None:
    assert boom.get("/v1/nope").json()["error"]["code"] == "not_found"
    assert boom.get("/v1/me").json()["error"]["code"] == "db_unavailable"  # ApiError — как раньше
    assert [r for r in caplog.records if r.name == "cryven.errors"] == []


def test_where_points_to_our_code(client: TestClient, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture) -> None:
    def broken() -> None:
        raise KeyError(EMAIL)

    monkeypatch.setattr(health, "get_settings", broken)
    assert client.get("/v1/health").status_code == 500
    line = logged(caplog)
    assert line.startswith("500 GET /v1/health: KeyError; где: app/routers/health.py:") and line.endswith(" health")
    assert EMAIL not in line
