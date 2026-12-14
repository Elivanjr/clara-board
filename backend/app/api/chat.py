"""Persistent room chat over WebSocket."""

import re

import jwt
from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.dependencies import get_current_user, get_db
from app.auth.jwt import decode_access_token
from app.database import SessionLocal
from app.models.chat import ChatMessage
from app.models.room import Participation, Room
from app.models.user import User
from app.services.event_bus import event_bus
from app.services.presence import presence
from app.services.presence import PRESENCE_CONNECTED, PRESENCE_DISCONNECTED
from app.services.event_bus import event_bus

router = APIRouter(prefix="/rooms", tags=["chat"])
EMOJI_RE = re.compile("[\\U0001F000-\\U0001FAFF\\u2600-\\u27BF\\uFE0F\\u200D]")
CHAT_EVENT = "chat.message"


async def broadcast_chat_event(event: dict) -> None:
    """Forward distributed chat events to sockets connected to this process."""

    if event.get("type") != CHAT_EVENT:
        return
    room_id = event.get("room_id")
    message = event.get("message")
    if isinstance(room_id, int) and isinstance(message, dict):
        await presence.broadcast(room_id, {"type": "chat_message", "message": message})


event_bus.subscribe(broadcast_chat_event)


class ChatMessageView(BaseModel):
    id: int
    usuario_id: int
    autor: str
    texto: str
    criado_em: str


class ChatSend(BaseModel):
    texto: str = Field(min_length=1, max_length=255)


def serialize_message(row: ChatMessage, author: str) -> dict:
    # Converte uma mensagem do banco para o formato enviado ao frontend.
    return {
        "id": row.id,
        "usuario_id": row.usuario_id,
        "autor": author,
        "texto": row.texto,
        "criado_em": row.criado_em.isoformat(),
    }


def require_member(db: Session, room_id: int, user_id: int) -> Room:
    room = db.get(Room, room_id)
    member = db.scalar(select(Participation).where(Participation.sala_id == room_id, Participation.usuario_id == user_id))
    if room is None:
        raise HTTPException(status_code=404, detail="room not found")
    if member is None:
        raise HTTPException(status_code=403, detail="user is not a room participant")
    return room


@router.get("/{room_id}/chat/messages", response_model=list[ChatMessageView])
def list_messages(room_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    # Lista o histórico de mensagens de uma sala autorizada.
    require_member(db, room_id, user.id)
    rows = db.execute(
        select(ChatMessage, User.nome)
        .join(User, User.id == ChatMessage.usuario_id)
        .where(ChatMessage.sala_id == room_id)
        .order_by(ChatMessage.id)
    )
    return [serialize_message(row[0], row[1]) for row in rows]


@router.websocket("/{room_id}/chat")
async def room_chat(websocket: WebSocket, room_id: int, token: str = Query(...)):
    # Recebe, persiste e transmite mensagens aos membros conectados.
    try:
        payload = decode_access_token(token)
        user_id = int(payload["sub"])
    except (jwt.InvalidTokenError, KeyError, ValueError):
        await websocket.close(code=4401, reason="invalid authentication credentials")
        return

    db = SessionLocal()
    connected = False
    try:
        room = db.get(Room, room_id)
        member = db.scalar(select(Participation).where(Participation.sala_id == room_id, Participation.usuario_id == user_id))
        user = db.get(User, user_id)
        if room is None or member is None or user is None:
            await websocket.close(code=4403, reason="room access denied")
            return
        rows = db.execute(
            select(ChatMessage, User.nome)
            .join(User, User.id == ChatMessage.usuario_id)
            .where(ChatMessage.sala_id == room_id)
            .order_by(ChatMessage.id)
        )
        history = [serialize_message(row[0], row[1]) for row in rows]
        await websocket.accept()
        if presence.connect(room_id, user_id, websocket):
            event_bus.publish({"type": PRESENCE_CONNECTED, "room_id": room_id, "user_id": user_id})
        connected = True
        await websocket.send_json({"type": "chat_history", "messages": history})
    finally:
        db.close()

    try:
        while True:
            payload = await websocket.receive_json()
            if payload.get("type") != "chat_message":
                await websocket.send_json({"type": "error", "detail": "invalid chat message"})
                continue
            try:
                message = ChatSend.model_validate(payload)
            except Exception:
                await websocket.send_json({"type": "error", "detail": "invalid chat message"})
                continue
            text = message.texto.strip()
            if not text or len(text) > 255 or EMOJI_RE.search(text):
                await websocket.send_json({"type": "error", "detail": "invalid chat message"})
                continue
            db = SessionLocal()
            try:
                member = db.scalar(select(Participation).where(Participation.sala_id == room_id, Participation.usuario_id == user_id))
                user = db.get(User, user_id)
                if member is None or user is None:
                    await websocket.close(code=4403, reason="room access revoked")
                    return
                row = ChatMessage(sala_id=room_id, usuario_id=user_id, texto=text)
                db.add(row)
                db.commit()
                db.refresh(row)
                chat_message = serialize_message(row, user.nome)
            finally:
                db.close()
            await presence.broadcast(room_id, {"type": "chat_message", "message": chat_message})
            event_bus.publish({"type": CHAT_EVENT, "room_id": room_id, "message": chat_message})
    except WebSocketDisconnect:
        pass
    finally:
        if connected and presence.disconnect(room_id, user_id, websocket):
            event_bus.publish({"type": PRESENCE_DISCONNECTED, "room_id": room_id, "user_id": user_id})
            await presence.broadcast(room_id, {"type": "presence_changed"}, exclude_user=user_id)
