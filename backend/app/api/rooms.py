import secrets
from typing import Annotated

import jwt

from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth.dependencies import get_current_user, get_db
from app.auth.jwt import decode_access_token
from app.database import SessionLocal
from app.models.room import JoinRequest, Participation, Room
from app.models.user import User
from app.services.presence import presence
from app.services.presence import PRESENCE_CONNECTED, PRESENCE_DISCONNECTED
from app.services.event_bus import event_bus

router = APIRouter(prefix="/rooms", tags=["rooms"])


class RoomCreateInput(BaseModel):
    nome: str = Field(min_length=1, max_length=120)
    max_participantes: int = Field(ge=1, le=10)


class RoomUpdateInput(BaseModel):
    nome: str = Field(min_length=1, max_length=120)


class RoomView(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    codigo: str
    nome: str
    max_participantes: int


class ActiveRoomView(BaseModel):
    id: int
    codigo: str
    nome: str
    max_participantes: int
    papel: str


class JoinRequestView(BaseModel):
    id: int
    sala_id: int
    usuario_id: int
    nome: str
    status: str


class ParticipantView(BaseModel):
    usuario_id: int
    nome: str
    papel: str


def current_user_room(db: Session, user_id: int):
    # Busca a participação ativa do usuário em uma sala.
    return db.scalar(select(Participation).where(Participation.usuario_id == user_id))


def room_count(db: Session, room_id: int) -> int:
    # Conta os participantes persistidos da sala.
    return db.scalar(select(func.count()).select_from(Participation).where(Participation.sala_id == room_id)) or 0


def require_admin(db: Session, room_id: int, user_id: int):
    # Garante que o usuário seja administrador da sala informada.
    participation = db.scalar(select(Participation).where(Participation.sala_id == room_id, Participation.usuario_id == user_id))
    if participation is None or participation.papel != "administrador":
        raise HTTPException(status_code=403, detail="only the room administrator may do this")
    return participation


@router.post("", response_model=RoomView, status_code=status.HTTP_201_CREATED)
def create_room(data: RoomCreateInput, user: Annotated[User, Depends(get_current_user)], db: Annotated[Session, Depends(get_db)]):
    # Cria a sala e a participação administrativa do usuário.
    if current_user_room(db, user.id):
        raise HTTPException(status_code=409, detail="user already owns or participates in a room")
    room = Room(
        codigo=secrets.token_hex(6),
        nome=data.nome.strip(),
        max_participantes=data.max_participantes,
    )
    db.add(room)
    db.flush()
    db.add(Participation(sala_id=room.id, usuario_id=user.id, papel="administrador"))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="user already owns or participates in a room")
    db.refresh(room)
    return room


@router.get("/me/active", response_model=ActiveRoomView)
def get_my_active_room(user: Annotated[User, Depends(get_current_user)], db: Annotated[Session, Depends(get_db)]):
    # Recupera a sala ativa para restaurar a sessão do usuário.
    participation = current_user_room(db, user.id)
    if participation is None:
        raise HTTPException(status_code=404, detail="active room not found")
    room = db.get(Room, participation.sala_id)
    if room is None:
        raise HTTPException(status_code=404, detail="active room not found")
    return ActiveRoomView(
        id=room.id,
        codigo=room.codigo,
        nome=room.nome,
        max_participantes=room.max_participantes,
        papel=participation.papel,
    )


@router.get("/{codigo}", response_model=RoomView)
def get_room(codigo: str, user: Annotated[User, Depends(get_current_user)], db: Annotated[Session, Depends(get_db)]):
    room = db.scalar(select(Room).where(func.upper(Room.codigo) == codigo.upper()))
    if room is None:
        raise HTTPException(status_code=404, detail="room not found")
    return room


@router.patch("/{room_id}", response_model=RoomView)
def update_room(room_id: int, data: RoomUpdateInput, user: Annotated[User, Depends(get_current_user)], db: Annotated[Session, Depends(get_db)]):
    room = db.get(Room, room_id)
    if room is None:
        raise HTTPException(status_code=404, detail="room not found")
    require_admin(db, room_id, user.id)
    room.nome = data.nome.strip()
    db.commit()
    db.refresh(room)
    return room


@router.delete("/{room_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_room(room_id: int, user: Annotated[User, Depends(get_current_user)], db: Annotated[Session, Depends(get_db)]):
    room = db.get(Room, room_id)
    if room is None:
        raise HTTPException(status_code=404, detail="room not found")
    require_admin(db, room_id, user.id)
    db.delete(room)
    db.commit()
    await presence.close_room(room_id, code=4404)


@router.get("/{room_id}/participants", response_model=list[ParticipantView])
def list_connected_participants(room_id: int, user: Annotated[User, Depends(get_current_user)], db: Annotated[Session, Depends(get_db)]):
    if db.get(Room, room_id) is None:
        raise HTTPException(status_code=404, detail="room not found")
    if db.scalar(select(Participation).where(Participation.sala_id == room_id, Participation.usuario_id == user.id)) is None:
        raise HTTPException(status_code=403, detail="user is not a room participant")
    connected_ids = presence.connected_user_ids(room_id)
    if not connected_ids:
        return []
    rows = db.execute(
        select(User.id, User.nome, Participation.papel)
        .join(Participation, Participation.usuario_id == User.id)
        .where(Participation.sala_id == room_id, User.id.in_(connected_ids))
    )
    return [ParticipantView(usuario_id=row.id, nome=row.nome, papel=row.papel) for row in rows]


@router.delete("/{room_id}/participants/{participant_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_participant(room_id: int, participant_id: int, user: Annotated[User, Depends(get_current_user)], db: Annotated[Session, Depends(get_db)]):
    room = db.scalar(select(Room).where(Room.id == room_id).with_for_update())
    if room is None:
        raise HTTPException(status_code=404, detail="room not found")
    require_admin(db, room_id, user.id)
    participation = db.scalar(select(Participation).where(Participation.sala_id == room_id, Participation.usuario_id == participant_id))
    if participation is None or participation.papel == "administrador":
        raise HTTPException(status_code=404, detail="participant not found")
    join_request = db.scalar(
        select(JoinRequest)
        .where(JoinRequest.sala_id == room_id, JoinRequest.usuario_id == participant_id)
        .with_for_update()
    )
    if join_request is None:
        db.add(JoinRequest(sala_id=room_id, usuario_id=participant_id, status="removida"))
    else:
        join_request.status = "removida"
    db.delete(participation)
    db.commit()
    await presence.close_user(room_id, participant_id)
    await presence.broadcast(room_id, {"type": "presence_changed"})


@router.post("/{room_id}/leave", status_code=status.HTTP_204_NO_CONTENT)
async def leave_room(room_id: int, user: Annotated[User, Depends(get_current_user)], db: Annotated[Session, Depends(get_db)]):
    room = db.get(Room, room_id)
    if room is None:
        raise HTTPException(status_code=404, detail="room not found")
    participation = db.scalar(select(Participation).where(Participation.sala_id == room_id, Participation.usuario_id == user.id))
    if participation is None:
        raise HTTPException(status_code=404, detail="user is not a room participant")
    if participation.papel == "administrador":
        db.delete(room)
        db.commit()
        await presence.close_room(room_id, code=4404)
    else:
        db.delete(participation)
        db.commit()
        await presence.close_user(room_id, user.id)
        await presence.broadcast(room_id, {"type": "presence_changed"})


@router.websocket("/{room_id}/presence")
async def room_presence(websocket: WebSocket, room_id: int, token: str):
    # Registra a conexão e transmite mudanças de presença da sala.
    try:
        payload = decode_access_token(token)
        user_id = int(payload["sub"])
    except (jwt.InvalidTokenError, KeyError, ValueError):
        await websocket.close(code=4401, reason="invalid authentication credentials")
        return

    db = SessionLocal()
    try:
        room = db.get(Room, room_id)
        participation = db.scalar(select(Participation).where(Participation.sala_id == room_id, Participation.usuario_id == user_id))
        if room is None or participation is None:
            await websocket.close(code=4403, reason="room access denied")
            return
    finally:
        db.close()

    await websocket.accept()
    if presence.connect(room_id, user_id, websocket):
        event_bus.publish({"type": PRESENCE_CONNECTED, "room_id": room_id, "user_id": user_id})
    await presence.broadcast(room_id, {"type": "presence_changed"})
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        if presence.disconnect(room_id, user_id, websocket):
            event_bus.publish({"type": PRESENCE_DISCONNECTED, "room_id": room_id, "user_id": user_id})
            await presence.broadcast(room_id, {"type": "presence_changed"})


@router.post("/{codigo}/requests", response_model=JoinRequestView, status_code=status.HTTP_201_CREATED)
def request_join(codigo: str, user: Annotated[User, Depends(get_current_user)], db: Annotated[Session, Depends(get_db)]):
    # Registra uma solicitação de entrada em uma sala.
    room = db.scalar(select(Room).where(func.upper(Room.codigo) == codigo.upper()).with_for_update())
    if room is None:
        raise HTTPException(status_code=404, detail="room not found")
    if current_user_room(db, user.id):
        raise HTTPException(status_code=409, detail="user already owns or participates in a room")
    if room_count(db, room.id) >= room.max_participantes:
        raise HTTPException(status_code=409, detail="room is full")
    existing = db.scalar(
        select(JoinRequest)
        .where(JoinRequest.sala_id == room.id, JoinRequest.usuario_id == user.id)
        .with_for_update()
    )
    if existing is not None:
        if existing.status == "pendente":
            raise HTTPException(status_code=409, detail="a request already exists for this room")
        if existing.status == "removida":
            raise HTTPException(status_code=403, detail="user was removed from this room")
        if existing.status == "recusada":
            raise HTTPException(status_code=403, detail="join request was rejected for this room")
        if existing.status != "aprovada":
            raise HTTPException(status_code=409, detail="a request already exists for this room")
        db.delete(existing)
        db.flush()
    request = JoinRequest(sala_id=room.id, usuario_id=user.id)
    db.add(request)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="a request already exists for this room")
    db.refresh(request)
    return JoinRequestView(
        id=request.id,
        sala_id=request.sala_id,
        usuario_id=request.usuario_id,
        nome=user.nome,
        status=request.status,
    )


@router.get("/{room_id}/requests", response_model=list[JoinRequestView])
def list_requests(room_id: int, user: Annotated[User, Depends(get_current_user)], db: Annotated[Session, Depends(get_db)]):
    if db.get(Room, room_id) is None:
        raise HTTPException(status_code=404, detail="room not found")
    require_admin(db, room_id, user.id)
    rows = db.execute(
        select(JoinRequest, User.nome)
        .join(User, User.id == JoinRequest.usuario_id)
        .where(JoinRequest.sala_id == room_id, JoinRequest.status == "pendente")
    )
    return [
        JoinRequestView(id=request.id, sala_id=request.sala_id, usuario_id=request.usuario_id, nome=name, status=request.status)
        for request, name in rows
    ]


@router.get("/{room_id}/requests/me", response_model=JoinRequestView)
def get_my_request(room_id: int, user: Annotated[User, Depends(get_current_user)], db: Annotated[Session, Depends(get_db)]):
    if db.get(Room, room_id) is None:
        raise HTTPException(status_code=404, detail="room not found")
    request = db.scalar(
        select(JoinRequest).where(
            JoinRequest.sala_id == room_id,
            JoinRequest.usuario_id == user.id,
        )
    )
    if request is None:
        raise HTTPException(status_code=404, detail="join request not found")
    return JoinRequestView(
        id=request.id,
        sala_id=request.sala_id,
        usuario_id=request.usuario_id,
        nome=user.nome,
        status=request.status,
    )


@router.post("/{room_id}/requests/{request_id}/decision", response_model=JoinRequestView)
def decide_request(room_id: int, request_id: int, approve: bool, user: Annotated[User, Depends(get_current_user)], db: Annotated[Session, Depends(get_db)]):
    # Aprova ou recusa uma solicitação com bloqueio da sala.
    room = db.scalar(select(Room).where(Room.id == room_id).with_for_update())
    if room is None:
        raise HTTPException(status_code=404, detail="room not found")
    require_admin(db, room_id, user.id)
    request = db.scalar(select(JoinRequest).where(JoinRequest.id == request_id, JoinRequest.sala_id == room_id).with_for_update())
    if request is None or request.status != "pendente":
        raise HTTPException(status_code=404, detail="pending request not found")
    if approve:
        if current_user_room(db, request.usuario_id):
            raise HTTPException(status_code=409, detail="requester already owns or participates in a room")
        if room_count(db, room_id) >= room.max_participantes:
            raise HTTPException(status_code=409, detail="room is full")
        db.add(Participation(sala_id=room_id, usuario_id=request.usuario_id, papel="participante"))
        request.status = "aprovada"
    else:
        request.status = "recusada"
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="request can no longer be approved")
    db.refresh(request)
    requester = db.get(User, request.usuario_id)
    return JoinRequestView(
        id=request.id,
        sala_id=request.sala_id,
        usuario_id=request.usuario_id,
        nome=requester.nome if requester else "Participante",
        status=request.status,
    )
