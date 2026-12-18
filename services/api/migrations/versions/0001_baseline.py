"""Исходная точка: таблиц ещё нет; первые таблицы появятся в A1.4 (контент) и A1.5 (пользователи).

Revision ID: 0001
Revises:
Create Date: 2026-12-18
"""

from collections.abc import Sequence

revision: str = "0001"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
