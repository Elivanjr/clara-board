"""Persistent operation log for room whiteboards."""

from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, JSON, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class BoardOperation(Base):
    __tablename__ = "operacoes_lousa"
    __table_args__ = (
        UniqueConstraint("sala_id", "usuario_id", "client_id", name="uq_lousa_operacao_cliente"),
        Index("ix_lousa_operacoes_sala_id_id", "sala_id", "id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    sala_id: Mapped[int] = mapped_column(ForeignKey("salas.id", ondelete="CASCADE"), nullable=False)
    usuario_id: Mapped[int] = mapped_column(ForeignKey("usuarios.id", ondelete="CASCADE"), nullable=False)
    client_id: Mapped[str] = mapped_column(String(36), nullable=False)
    operacao: Mapped[dict] = mapped_column(JSON, nullable=False)
    criado_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
