"""Persist chat messages per room."""

from alembic import op
import sqlalchemy as sa


revision = "0004_create_chat_messages"
down_revision = "0003_create_board_operations"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "mensagens_chat",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("sala_id", sa.Integer(), sa.ForeignKey("salas.id", ondelete="CASCADE"), nullable=False),
        sa.Column("usuario_id", sa.Integer(), sa.ForeignKey("usuarios.id", ondelete="CASCADE"), nullable=False),
        sa.Column("texto", sa.Text(), nullable=False),
        sa.Column("criado_em", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_mensagens_chat_sala_id_id", "mensagens_chat", ["sala_id", "id"])


def downgrade():
    op.drop_index("ix_mensagens_chat_sala_id_id", table_name="mensagens_chat")
    op.drop_table("mensagens_chat")
