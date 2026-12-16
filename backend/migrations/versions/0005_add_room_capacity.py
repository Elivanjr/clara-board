"""Add configurable participant limit to rooms."""

from alembic import op
import sqlalchemy as sa


revision = "0005_add_room_capacity"
down_revision = "0004_create_chat_messages"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "salas",
        sa.Column("max_participantes", sa.Integer(), server_default="4", nullable=False),
    )


def downgrade():
    op.drop_column("salas", "max_participantes")
