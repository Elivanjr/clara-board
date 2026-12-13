"""In-process registry for connected room WebSocket clients."""

from collections import defaultdict

from fastapi import WebSocket


class PresenceRegistry:
    # Mantém conexões WebSocket agrupadas por sala e usuário.
    def __init__(self) -> None:
        self._connections: dict[int, dict[int, set[WebSocket]]] = defaultdict(lambda: defaultdict(set))

    def connect(self, room_id: int, user_id: int, websocket: WebSocket) -> None:
        self._connections[room_id][user_id].add(websocket)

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
        return set(self._connections.get(room_id, {}))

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
