"""Persist whiteboard operations per room."""

from alembic import op
import sqlalchemy as sa


revision = "0003_create_board_operations"
down_revision = "0002_create_rooms"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "operacoes_lousa",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("sala_id", sa.Integer(), sa.ForeignKey("salas.id", ondelete="CASCADE"), nullable=False),
        sa.Column("usuario_id", sa.Integer(), sa.ForeignKey("usuarios.id", ondelete="CASCADE"), nullable=False),
        sa.Column("client_id", sa.String(length=36), nullable=False),
        sa.Column("operacao", sa.JSON(), nullable=False),
        sa.Column("criado_em", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("sala_id", "usuario_id", "client_id", name="uq_lousa_operacao_cliente"),
    )
    op.create_index("ix_lousa_operacoes_sala_id_id", "operacoes_lousa", ["sala_id", "id"])


def downgrade():
    op.drop_index("ix_lousa_operacoes_sala_id_id", table_name="operacoes_lousa")
    op.drop_table("operacoes_lousa")
