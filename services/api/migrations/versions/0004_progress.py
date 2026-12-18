"""Прогресс и мотивация (A1.6): журнал событий, состояние уроков и сценариев, ответы, тренажёры, XP, серии.

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-18
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = '0004'
down_revision: str | None = '0003'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table('learning_events',
    sa.Column('id', sa.BigInteger(), nullable=False),
    sa.Column('user_id', sa.BigInteger(), nullable=False),
    sa.Column('client_event_id', sa.Uuid(), nullable=False),
    sa.Column('type', sa.String(length=40), nullable=False),
    sa.Column('payload', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('client_ts', sa.DateTime(timezone=True), nullable=False),
    sa.Column('server_ts', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('user_id', 'client_event_id')
    )
    op.create_index('ix_learning_events_user_server_ts', 'learning_events', ['user_id', 'server_ts'], unique=False)
    op.create_table('lesson_progress',
    sa.Column('user_id', sa.BigInteger(), nullable=False),
    sa.Column('lesson', sa.String(length=80), nullable=False),
    sa.Column('version', sa.Integer(), nullable=False),
    sa.Column('status', sa.String(length=12), nullable=False),
    sa.Column('last_block', sa.SmallInteger(), nullable=False),
    sa.Column('score_pct', sa.SmallInteger(), nullable=True),
    sa.Column('started_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('completed_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False, comment='Время события, давшего текущее состояние'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('user_id', 'lesson')
    )
    op.create_table('quiz_answers',
    sa.Column('id', sa.BigInteger(), nullable=False),
    sa.Column('user_id', sa.BigInteger(), nullable=False),
    sa.Column('question', sa.String(length=80), nullable=False),
    sa.Column('context', sa.String(length=10), nullable=False),
    sa.Column('context_id', sa.String(length=80), nullable=True),
    sa.Column('answer', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('is_correct', sa.Boolean(), nullable=False),
    sa.Column('time_ms', sa.Integer(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_quiz_answers_question'), 'quiz_answers', ['question'], unique=False)
    op.create_index('ix_quiz_answers_user_created', 'quiz_answers', ['user_id', 'created_at'], unique=False)
    op.create_table('scenario_views',
    sa.Column('user_id', sa.BigInteger(), nullable=False),
    sa.Column('scenario', sa.String(length=80), nullable=False),
    sa.Column('completed', sa.Boolean(), nullable=False),
    sa.Column('views', sa.Integer(), nullable=False),
    sa.Column('last_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('user_id', 'scenario')
    )
    op.create_table('streak_freezes',
    sa.Column('user_id', sa.BigInteger(), nullable=False),
    sa.Column('day', sa.Date(), nullable=False),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('user_id', 'day')
    )
    op.create_table('trainer_sessions',
    sa.Column('id', sa.BigInteger(), nullable=False),
    sa.Column('user_id', sa.BigInteger(), nullable=False),
    sa.Column('skill', sa.String(length=30), nullable=False),
    sa.Column('mode', sa.String(length=10), nullable=False),
    sa.Column('correct', sa.SmallInteger(), nullable=False),
    sa.Column('total', sa.SmallInteger(), nullable=False),
    sa.Column('duration_s', sa.Integer(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index('ix_trainer_sessions_user_skill', 'trainer_sessions', ['user_id', 'skill'], unique=False)
    op.create_table('user_streaks',
    sa.Column('user_id', sa.BigInteger(), nullable=False),
    sa.Column('freezes_left', sa.SmallInteger(), server_default='0', nullable=False),
    sa.Column('freeze_awarded_on', sa.Date(), nullable=True),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('user_id')
    )
    op.create_table('xp_events',
    sa.Column('id', sa.BigInteger(), nullable=False),
    sa.Column('user_id', sa.BigInteger(), nullable=False),
    sa.Column('source', sa.String(length=20), nullable=False),
    sa.Column('source_id', sa.String(length=80), nullable=False),
    sa.Column('amount', sa.Integer(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, comment='Время события, за которое начислено'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('user_id', 'source', 'source_id')
    )
    op.create_index('ix_xp_events_user_created', 'xp_events', ['user_id', 'created_at'], unique=False)


def downgrade() -> None:
    op.drop_index('ix_xp_events_user_created', table_name='xp_events')
    op.drop_table('xp_events')
    op.drop_table('user_streaks')
    op.drop_index('ix_trainer_sessions_user_skill', table_name='trainer_sessions')
    op.drop_table('trainer_sessions')
    op.drop_table('streak_freezes')
    op.drop_table('scenario_views')
    op.drop_index('ix_quiz_answers_user_created', table_name='quiz_answers')
    op.drop_index(op.f('ix_quiz_answers_question'), table_name='quiz_answers')
    op.drop_table('quiz_answers')
    op.drop_table('lesson_progress')
    op.drop_index('ix_learning_events_user_server_ts', table_name='learning_events')
    op.drop_table('learning_events')
