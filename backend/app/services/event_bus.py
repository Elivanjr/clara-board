"""PostgreSQL-backed event bus shared by application instances."""

import asyncio
import json
from uuid import uuid4
from collections.abc import Awaitable, Callable
from typing import Any

import psycopg
from sqlalchemy import text

from app.config import database_url
from app.database import engine

EVENT_CHANNEL = "clara_events"
EventHandler = Callable[[dict[str, Any]], Awaitable[None]]


class PostgresEventBus:
    """Publishes events through PostgreSQL and dispatches them locally."""

    def __init__(self) -> None:
        self._handlers: list[EventHandler] = []
        self._instance_id = uuid4().hex
        self._stop_event = asyncio.Event()
        self._listener_task: asyncio.Task[None] | None = None

    def subscribe(self, handler: EventHandler) -> None:
        """Register a local callback for events received from PostgreSQL."""

        self._handlers.append(handler)

    def publish(self, event: dict[str, Any]) -> None:
        """Publish a JSON event to every application instance."""

        payload = json.dumps({**event, "_origin": self._instance_id}, separators=(",", ":"))
        with engine.begin() as connection:
            connection.execute(text("SELECT pg_notify(:channel, :payload)"), {"channel": EVENT_CHANNEL, "payload": payload})

    async def start(self) -> None:
        """Start the background listener for this application instance."""

        current_loop = asyncio.get_running_loop()
        if self._listener_task and not self._listener_task.done():
            if self._listener_task.get_loop() is current_loop:
                return
            self._listener_task.cancel()
            self._listener_task = None
        self._stop_event.clear()
        self._listener_task = asyncio.create_task(self._listen_forever())

    async def stop(self) -> None:
        """Stop the background listener cleanly during application shutdown."""

        self._stop_event.set()
        if self._listener_task:
            self._listener_task.cancel()
            if self._listener_task.get_loop() is asyncio.get_running_loop():
                await asyncio.gather(self._listener_task, return_exceptions=True)
            self._listener_task = None

    async def _listen_forever(self) -> None:
        """Keep a dedicated LISTEN connection and reconnect after failures."""

        conninfo = database_url().replace("postgresql+psycopg://", "postgresql://", 1)
        while not self._stop_event.is_set():
            try:
                async with await psycopg.AsyncConnection.connect(conninfo, autocommit=True) as connection:
                    await connection.execute(f"LISTEN {EVENT_CHANNEL}")
                    async for notification in connection.notifies():
                        event = self._decode(notification.payload)
                        if event is None:
                            continue
                        if event.get("_origin") == self._instance_id:
                            continue
                        await asyncio.gather(*(handler(event) for handler in self._handlers))
                        if self._stop_event.is_set():
                            return
            except asyncio.CancelledError:
                raise
            except Exception:
                await asyncio.sleep(1)

    @staticmethod
    def _decode(payload: str) -> dict[str, Any] | None:
        """Decode only object-shaped JSON payloads."""

        try:
            event = json.loads(payload)
        except json.JSONDecodeError:
            return None
        return event if isinstance(event, dict) else None


event_bus = PostgresEventBus()
