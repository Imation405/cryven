"""docs/api/openapi.json генерируется из кода: python -m app.openapi_export (из services/api)."""

import json
from pathlib import Path

from .main import app

TARGET = Path(__file__).resolve().parents[3] / "docs" / "api" / "openapi.json"


def render() -> str:
    return json.dumps(app.openapi(), ensure_ascii=False, indent=2) + "\n"


if __name__ == "__main__":
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    TARGET.write_text(render(), encoding="utf-8")
    print(f"записано: {TARGET}")
