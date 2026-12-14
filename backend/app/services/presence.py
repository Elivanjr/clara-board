"""In-process registry for connected room WebSocket clients."""

from collections import defaultdict

from fastapi import WebSocket

from app.services.event_bus import event_bus

PRESENCE_CONNECTED = "presence.connected"
PRESENCE_DISCONNECTED = "presence.disconnected"


class PresenceRegistry:
    # Mantém conexões WebSocket agrupadas por sala e usuário.
    def __init__(self) -> None:
        self._connections: dict[int, dict[int, set[WebSocket]]] = defaultdict(lambda: defaultdict(set))
        self._remote_connections: dict[int, dict[str, set[int]]] = defaultdict(lambda: defaultdict(set))

    def connect(self, room_id: int, user_id: int, websocket: WebSocket) -> bool:
        first_connection = user_id not in self._connections[room_id]
        self._connections[room_id][user_id].add(websocket)
        return first_connection

    def disconnect(self, room_id: int, user_id: int, websocket: WebSocket) -> bool:
        clients = self._connections.get(room_id, {}).get(user_id)
        if clients is None:
            return False
        clients.discard(websocket)
        if clients:
            return False
        self._connections[room_id].pop(user_id, None)
        if not self._connections[room_id]:
            self._connections.pop(room_id, None)
        return True

    def connected_user_ids(self, room_id: int) -> set[int]:
        local = set(self._connections.get(room_id, {}))
        remote = {user_id for users in self._remote_connections.get(room_id, {}).values() for user_id in users}
        return local | remote

    async def handle_distributed_event(self, event: dict) -> None:
        """Merge remote presence changes and notify local clients."""

        if event.get("type") not in {PRESENCE_CONNECTED, PRESENCE_DISCONNECTED}:
            return
        source = event.get("_origin")
        room_id = event.get("room_id")
        user_id = event.get("user_id")
        if not isinstance(source, str) or not isinstance(room_id, int) or not isinstance(user_id, int):
            return
        source_users = self._remote_connections[room_id][source]
        if event["type"] == PRESENCE_CONNECTED:
            source_users.add(user_id)
        else:
            source_users.discard(user_id)
            if not source_users:
                self._remote_connections[room_id].pop(source, None)
        await self.broadcast(room_id, {"type": "presence_changed"})

    async def broadcast(self, room_id: int, message: dict, exclude_user: int | None = None) -> None:
        stale: list[tuple[int, WebSocket]] = []
        for user_id, clients in list(self._connections.get(room_id, {}).items()):
            if user_id == exclude_user:
                continue
            for client in list(clients):
                try:
                    await client.send_json(message)
                except Exception:
                    stale.append((user_id, client))
        for user_id, client in stale:
            self.disconnect(room_id, user_id, client)

    async def close_user(self, room_id: int, user_id: int, code: int = 4403) -> None:
        clients = list(self._connections.get(room_id, {}).get(user_id, ()))
        for client in clients:
            try:
                await client.close(code=code, reason="room access revoked")
            except Exception:
                pass

    async def close_room(self, room_id: int, code: int = 4404) -> None:
        for user_id in list(self._connections.get(room_id, {})):
            await self.close_user(room_id, user_id, code)


presence = PresenceRegistry()
event_bus.subscribe(presence.handle_distributed_event)
