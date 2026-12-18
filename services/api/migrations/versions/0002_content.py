"""Контент (A1.4): релизы импорта, версии единиц контента, тексты.

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-18
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = '0002'
down_revision: str | None = '0001'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table('content_releases',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('drafts', sa.Boolean(), nullable=False, comment='Импорт с черновиками (--drafts), для разработки'),
    sa.Column('stats', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_table('content_texts',
    sa.Column('locale', sa.String(length=8), nullable=False),
    sa.Column('key', sa.String(length=200), nullable=False),
    sa.Column('version', sa.Integer(), nullable=False),
    sa.Column('text', sa.Text(), nullable=True),
    sa.PrimaryKeyConstraint('locale', 'key')
    )
    op.create_table('content_versions',
    sa.Column('kind', sa.String(length=16), nullable=False),
    sa.Column('slug', sa.String(length=80), nullable=False),
    sa.Column('version', sa.Integer(), nullable=False),
    sa.Column('release_id', sa.Integer(), nullable=False),
    sa.Column('hash', sa.String(length=64), nullable=True),
    sa.Column('data', postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    sa.ForeignKeyConstraint(['release_id'], ['content_releases.id'], ),
    sa.PrimaryKeyConstraint('kind', 'slug', 'version')
    )
    op.create_index(op.f('ix_content_versions_release_id'), 'content_versions', ['release_id'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_content_versions_release_id'), table_name='content_versions')
    op.drop_table('content_versions')
    op.drop_table('content_texts')
    op.drop_table('content_releases')
