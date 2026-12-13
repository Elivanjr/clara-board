"""Create rooms, participations and entry requests."""

from alembic import op
import sqlalchemy as sa

revision = "0002_create_rooms"
down_revision = "0001_create_usuarios"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "salas",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("codigo", sa.String(length=12), nullable=False),
        sa.Column("nome", sa.String(length=120), nullable=False),
        sa.UniqueConstraint("codigo", name="uq_salas_codigo"),
    )
    op.create_index("ix_salas_codigo", "salas", ["codigo"])
    op.create_table(
        "participacoes",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("sala_id", sa.Integer(), sa.ForeignKey("salas.id", ondelete="CASCADE"), nullable=False),
        sa.Column("usuario_id", sa.Integer(), sa.ForeignKey("usuarios.id", ondelete="CASCADE"), nullable=False),
        sa.Column("papel", sa.String(length=16), nullable=False),
        sa.UniqueConstraint("usuario_id", name="uq_participacao_usuario"),
    )
    op.create_index("ix_participacoes_sala_id", "participacoes", ["sala_id"])
    op.create_table(
        "solicitacoes_entrada",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("sala_id", sa.Integer(), sa.ForeignKey("salas.id", ondelete="CASCADE"), nullable=False),
        sa.Column("usuario_id", sa.Integer(), sa.ForeignKey("usuarios.id", ondelete="CASCADE"), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.UniqueConstraint("sala_id", "usuario_id", name="uq_solicitacao_sala_usuario"),
    )
    op.create_index("ix_solicitacoes_entrada_sala_id", "solicitacoes_entrada", ["sala_id"])


def downgrade():
    op.drop_table("solicitacoes_entrada")
    op.drop_index("ix_participacoes_sala_id", table_name="participacoes")
    op.drop_table("participacoes")
    op.drop_index("ix_salas_codigo", table_name="salas")
    op.drop_table("salas")
