"""Коды входа по SMS (A1.12): phone_otps.

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-30
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = '0006'
down_revision: str | None = '0005'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table('phone_otps',
    sa.Column('phone', sa.String(length=20), nullable=False),
    sa.Column('code_hash', sa.String(length=64), nullable=True, comment='NULL — действующего кода нет (использован или погашен)'),
    sa.Column('expires_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('attempts', sa.SmallInteger(), nullable=False, comment='Неверные вводы текущего кода'),
    sa.Column('sends', sa.SmallInteger(), nullable=False, comment='SMS в текущем окне лимита'),
    sa.Column('window_started_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('sent_at', sa.DateTime(timezone=True), nullable=True, comment='Последняя отправка'),
    sa.PrimaryKeyConstraint('phone')
    )
    op.create_index(op.f('ix_phone_otps_sent_at'), 'phone_otps', ['sent_at'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_phone_otps_sent_at'), table_name='phone_otps')
    op.drop_table('phone_otps')
