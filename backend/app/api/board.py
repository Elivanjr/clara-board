"""Persistent collaborative whiteboard operations."""

import json
from typing import Annotated, Literal
from uuid import UUID

import jwt
from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.auth.dependencies import get_current_user, get_db
from app.auth.jwt import decode_access_token
from app.database import SessionLocal
from app.models.board import BoardOperation
from app.models.room import Participation, Room
from app.models.user import User
from app.services.event_bus import event_bus
from app.services.presence import presence
from app.services.presence import PRESENCE_CONNECTED, PRESENCE_DISCONNECTED
from app.services.event_bus import event_bus

router = APIRouter(prefix="/rooms", tags=["board"])
HEX_COLOR = r"^#[0-9A-Fa-f]{6}$"
BOARD_OPERATION_EVENT = "board.operation"
BOARD_PREVIEW_EVENT = "board.preview"
BOARD_CURSOR_EVENT = "board.cursor"


async def broadcast_board_event(event: dict) -> None:
    """Forward distributed board events to sockets connected to this process."""

    event_type = event.get("type")
    if event_type not in {BOARD_OPERATION_EVENT, BOARD_PREVIEW_EVENT, BOARD_CURSOR_EVENT}:
        return
    room_id = event.get("room_id")
    message = event.get("message")
    if isinstance(room_id, int) and isinstance(message, dict):
        await presence.broadcast(room_id, message)


event_bus.subscribe(broadcast_board_event)


class Point(BaseModel):
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)


class BrushOperation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tool: Literal["brush", "eraser"]
    points: list[Point] = Field(min_length=2, max_length=4096)
    color: str = Field(pattern=HEX_COLOR)
    size: float = Field(gt=0, le=64)
    screen_size: bool = False
    gradient: bool = False
    color_b: str | None = Field(default=None, pattern=HEX_COLOR)

    @model_validator(mode="after")
    def validate_gradient(self):
        if self.gradient and self.color_b is None:
            raise ValueError("gradient brush requires color_b")
        return self


class ShapeOperation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tool: Literal["shape"]
    shape: Literal["rect", "circle", "line", "arrow"]
    start: Point
    end: Point
    color: str = Field(pattern=HEX_COLOR)
    size: float = Field(gt=0, le=64)
    screen_size: bool = False


class FillOperation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tool: Literal["fill"]
    point: Point
    color: str = Field(pattern=HEX_COLOR)


class FlashcardOperation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tool: Literal["flashcard"]
    action: Literal["add", "move", "delete", "update"]
    card_id: str = Field(min_length=1, max_length=64)
    position: Point
    kind: Literal["text", "card"] = "card"
    title: str | None = Field(default=None, max_length=50)
    content: str | None = Field(default=None, max_length=160)
    text: str | None = Field(default=None, max_length=500)
    font_size: int | None = Field(default=None, ge=10, le=200)
    accent: str = Field(default="#EC4899", pattern=HEX_COLOR)
    width: float | None = Field(default=None, gt=0, le=1)
    height: float | None = Field(default=None, gt=0, le=1)


class ShapeUpdateOperation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tool: Literal["shape_update"]
    target_id: int = Field(gt=0)
    start: Point
    end: Point


class HistoryOperation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tool: Literal["history"]
    action: Literal["undo", "redo"]
    target_id: int = Field(gt=0)


class BrushPreviewOperation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tool: Literal["brush", "eraser"]
    points: list[Point] = Field(min_length=1, max_length=256)
    color: str = Field(pattern=HEX_COLOR)
    size: float = Field(gt=0, le=64)
    screen_size: bool = False
    gradient: bool = False
    color_b: str | None = Field(default=None, pattern=HEX_COLOR)

    @model_validator(mode="after")
    def validate_gradient(self):
        if self.gradient and self.color_b is None:
            raise ValueError("gradient brush requires color_b")
        return self


class ShapePreviewOperation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tool: Literal["shape"]
    shape: Literal["rect", "circle", "line", "arrow"]
    start: Point
    end: Point
    color: str = Field(pattern=HEX_COLOR)
    size: float = Field(gt=0, le=64)
    screen_size: bool = False


BoardOperationInput = Annotated[
    BrushOperation | ShapeOperation | FillOperation | FlashcardOperation | ShapeUpdateOperation | HistoryOperation,
    Field(discriminator="tool"),
]


class BoardMessage(BaseModel):
    model_config = ConfigDict(extra="forbid")
    type: Literal["operation"]
    client_id: UUID
    operation: BoardOperationInput


BoardPreviewInput = Annotated[
    BrushPreviewOperation | ShapePreviewOperation,
    Field(discriminator="tool"),
]


class BoardPreviewMessage(BaseModel):
    model_config = ConfigDict(extra="forbid")
    type: Literal["board_preview"]
    client_id: UUID
    sequence: int = Field(ge=0)
    operation: BoardPreviewInput


class BoardCursorMessage(BaseModel):
    model_config = ConfigDict(extra="forbid")
    type: Literal["board_cursor"]
    position: Point | None = None
    visible: bool = True


def serialize_operation(row: BoardOperation) -> dict:
    # Converte uma operação persistida para o protocolo da lousa.
    return {
        "id": row.id,
        "client_id": row.client_id,
        "usuario_id": row.usuario_id,
        "operation": row.operacao,
        "created_at": row.criado_em.isoformat(),
    }


@router.get("/{room_id}/board/operations")
def list_board_operations(
    room_id: int,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    after: int = Query(default=0, ge=0),
):
    # Retorna as operações da lousa a partir de um identificador opcional.
    room = db.get(Room, room_id)
    if room is None:
        raise HTTPException(status_code=404, detail="room not found")
    member = db.scalar(
        select(Participation).where(
            Participation.sala_id == room_id,
            Participation.usuario_id == user.id,
        )
    )
    if member is None:
        raise HTTPException(status_code=403, detail="user is not a room participant")
    rows = db.scalars(
        select(BoardOperation)
        .where(BoardOperation.sala_id == room_id, BoardOperation.id > after)
        .order_by(BoardOperation.id)
    )
    return [serialize_operation(row) for row in rows]


@router.websocket("/{room_id}/board")
async def room_board(websocket: WebSocket, room_id: int, token: str):
    # Sincroniza operações e prévias entre participantes da mesma sala.
    try:
        payload = decode_access_token(token)
        user_id = int(payload["sub"])
    except (jwt.InvalidTokenError, KeyError, ValueError):
        await websocket.close(code=4401, reason="invalid authentication credentials")
        return

    connected = False
    db = SessionLocal()
    try:
        room = db.scalar(select(Room).where(Room.id == room_id).with_for_update())
        member = db.scalar(
            select(Participation).where(
                Participation.sala_id == room_id,
                Participation.usuario_id == user_id,
            )
        )
        user = db.get(User, user_id)
        if room is None or member is None or user is None:
            await websocket.close(code=4403, reason="room access denied")
            return
        user_name = user.nome
        rows = db.scalars(
            select(BoardOperation)
            .where(BoardOperation.sala_id == room_id)
            .order_by(BoardOperation.id)
        )
        snapshot = [serialize_operation(row) for row in rows]
        await websocket.accept()
        if presence.connect(room_id, user_id, websocket):
            event_bus.publish({"type": PRESENCE_CONNECTED, "room_id": room_id, "user_id": user_id})
        connected = True
        await websocket.send_json({"type": "board_snapshot", "operations": snapshot})
        db.commit()
    except Exception:
        db.rollback()
        if connected:
            presence.disconnect(room_id, user_id, websocket)
        try:
            await websocket.close(code=1011, reason="could not initialize board connection")
        except Exception:
            pass
        return
    finally:
        db.close()

    try:
        await presence.broadcast(room_id, {"type": "presence_changed"}, exclude_user=user_id)
        while True:
            raw = await websocket.receive_text()
            if len(raw.encode("utf-8")) > 128 * 1024:
                await websocket.send_json({"type": "error", "detail": "board operation is too large"})
                continue
            try:
                payload = json.loads(raw)
                if isinstance(payload, dict) and payload.get("type") == "board_preview":
                    preview = BoardPreviewMessage.model_validate(payload)
                    preview_event = {
                        "type": "board_preview",
                        "client_id": str(preview.client_id),
                        "sequence": preview.sequence,
                        "usuario_id": user_id,
                        "operation": preview.operation.model_dump(mode="json", exclude_unset=True),
                    }
                    await presence.broadcast(room_id, preview_event)
                    event_bus.publish({"type": BOARD_PREVIEW_EVENT, "room_id": room_id, "message": preview_event})
                    continue
                if isinstance(payload, dict) and payload.get("type") == "board_cursor":
                    cursor = BoardCursorMessage.model_validate(payload)
                    cursor_event = {
                        "type": "board_cursor",
                        "usuario_id": user_id,
                        "usuario_nome": user_name,
                        "position": cursor.position.model_dump(mode="json") if cursor.position else None,
                        "visible": cursor.visible and cursor.position is not None,
                    }
                    await presence.broadcast(room_id, cursor_event)
                    event_bus.publish({"type": BOARD_CURSOR_EVENT, "room_id": room_id, "message": cursor_event})
                    continue
                message = BoardMessage.model_validate(payload)
            except (json.JSONDecodeError, ValidationError):
                await websocket.send_json({"type": "error", "detail": "invalid board operation"})
                continue

            db = SessionLocal()
            try:
                locked_room = db.scalar(select(Room).where(Room.id == room_id).with_for_update())
                current_member = db.scalar(
                    select(Participation)
                    .where(Participation.sala_id == room_id, Participation.usuario_id == user_id)
                    .with_for_update()
                )
                if locked_room is None or current_member is None:
                    await websocket.close(code=4403, reason="room access revoked")
                    return
                row = db.scalar(
                    select(BoardOperation).where(
                        BoardOperation.sala_id == room_id,
                        BoardOperation.usuario_id == user_id,
                        BoardOperation.client_id == str(message.client_id),
                    )
                )
                if row is None:
                    if isinstance(message.operation, HistoryOperation):
                        own_rows = db.scalars(
                            select(BoardOperation)
                            .where(
                                BoardOperation.sala_id == room_id,
                                BoardOperation.usuario_id == user_id,
                            )
                            .order_by(BoardOperation.id)
                        )
                        active_ids: set[int] = set()
                        redo_stack: list[int] = []
                        for own_row in own_rows:
                            saved = own_row.operacao
                            if saved.get("tool") != "history":
                                active_ids.add(own_row.id)
                                redo_stack.clear()
                            elif saved.get("action") == "undo":
                                active_ids.discard(saved["target_id"])
                                redo_stack.append(saved["target_id"])
                            elif saved.get("action") == "redo":
                                active_ids.add(saved["target_id"])
                                if redo_stack and redo_stack[-1] == saved["target_id"]:
                                    redo_stack.pop()

                        request = message.operation
                        expected_id = max(active_ids) if request.action == "undo" and active_ids else None
                        if request.action == "redo" and redo_stack:
                            expected_id = redo_stack[-1]
                        if expected_id != request.target_id:
                            await websocket.send_json({
                                "type": "error",
                                "detail": "undo/redo must target your next available operation",
                            })
                            db.rollback()
                            continue

                    row = BoardOperation(
                        sala_id=room_id,
                        usuario_id=user_id,
                        client_id=str(message.client_id),
                        operacao=message.operation.model_dump(mode="json", exclude_unset=True),
                    )
                    db.add(row)
                    db.commit()
                    db.refresh(row)
                else:
                    db.rollback()
                event = {"type": "board_operation", "operation": serialize_operation(row)}
            except SQLAlchemyError:
                db.rollback()
                await websocket.send_json({"type": "error", "detail": "operation could not be saved"})
                continue
            finally:
                db.close()

            await presence.broadcast(room_id, event)
            event_bus.publish({"type": BOARD_OPERATION_EVENT, "room_id": room_id, "message": event})
    except WebSocketDisconnect:
        pass
    finally:
        if connected and presence.disconnect(room_id, user_id, websocket):
            event_bus.publish({"type": PRESENCE_DISCONNECTED, "room_id": room_id, "user_id": user_id})
            await presence.broadcast(room_id, {"type": "presence_changed"}, exclude_user=user_id)
