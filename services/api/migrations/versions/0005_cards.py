"""Карточки FSRS (A1.7): card_progress, card_reviews.

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-18
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = '0005'
down_revision: str | None = '0004'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table('card_progress',
    sa.Column('user_id', sa.BigInteger(), nullable=False),
    sa.Column('card', sa.String(length=80), nullable=False),
    sa.Column('state', sa.String(length=10), nullable=False),
    sa.Column('stability', sa.Float(), nullable=True),
    sa.Column('difficulty', sa.Float(), nullable=True),
    sa.Column('reps', sa.Integer(), nullable=False),
    sa.Column('lapses', sa.Integer(), nullable=False),
    sa.Column('due_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('last_review_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('first_review_at', sa.DateTime(timezone=True), nullable=False, comment='Для лимита новых карточек в день'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('user_id', 'card')
    )
    op.create_index('ix_card_progress_user_due', 'card_progress', ['user_id', 'due_at'], unique=False)
    op.create_table('card_reviews',
    sa.Column('id', sa.BigInteger(), nullable=False),
    sa.Column('user_id', sa.BigInteger(), nullable=False),
    sa.Column('card', sa.String(length=80), nullable=False),
    sa.Column('client_event_id', sa.Uuid(), nullable=False),
    sa.Column('rating', sa.SmallInteger(), nullable=False),
    sa.Column('elapsed_days', sa.Integer(), nullable=False),
    sa.Column('scheduled_days', sa.Integer(), nullable=False),
    sa.Column('reviewed_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index('ix_card_reviews_user_card', 'card_reviews', ['user_id', 'card', 'reviewed_at'], unique=False)


def downgrade() -> None:
    op.drop_index('ix_card_reviews_user_card', table_name='card_reviews')
    op.drop_table('card_reviews')
    op.drop_index('ix_card_progress_user_due', table_name='card_progress')
    op.drop_table('card_progress')
