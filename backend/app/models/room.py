from sqlalchemy import ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class Room(Base):
    __tablename__ = "salas"

    id: Mapped[int] = mapped_column(primary_key=True)
    codigo: Mapped[str] = mapped_column(String(12), unique=True, nullable=False, index=True)
    nome: Mapped[str] = mapped_column(String(120), nullable=False)
    max_participantes: Mapped[int] = mapped_column(Integer, nullable=False, default=4)


class Participation(Base):
    __tablename__ = "participacoes"
    __table_args__ = (UniqueConstraint("usuario_id", name="uq_participacao_usuario"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    sala_id: Mapped[int] = mapped_column(ForeignKey("salas.id", ondelete="CASCADE"), nullable=False, index=True)
    usuario_id: Mapped[int] = mapped_column(ForeignKey("usuarios.id", ondelete="CASCADE"), nullable=False)
    papel: Mapped[str] = mapped_column(String(16), nullable=False)


class JoinRequest(Base):
    __tablename__ = "solicitacoes_entrada"
    __table_args__ = (UniqueConstraint("sala_id", "usuario_id", name="uq_solicitacao_sala_usuario"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    sala_id: Mapped[int] = mapped_column(ForeignKey("salas.id", ondelete="CASCADE"), nullable=False, index=True)
    usuario_id: Mapped[int] = mapped_column(ForeignKey("usuarios.id", ondelete="CASCADE"), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="pendente")
