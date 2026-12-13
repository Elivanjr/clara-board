import asyncio

from app.services.presence import PresenceRegistry


class FakeWebSocket:
    def __init__(self):
        self.sent = []
        self.closed = []

    async def send_json(self, message):
        self.sent.append(message)

    async def close(self, code, reason):
        self.closed.append((code, reason))


def test_registry_counts_users_until_their_last_connection_closes():
    registry = PresenceRegistry()
    tab_one = FakeWebSocket()
    tab_two = FakeWebSocket()
    registry.connect(7, 21, tab_one)
    registry.connect(7, 21, tab_two)

    assert registry.connected_user_ids(7) == {21}
    assert registry.disconnect(7, 21, tab_one) is False
    assert registry.connected_user_ids(7) == {21}
    assert registry.disconnect(7, 21, tab_two) is True
    assert registry.connected_user_ids(7) == set()


def test_broadcast_and_access_revocation_are_scoped_to_user_and_room():
    registry = PresenceRegistry()
    target = FakeWebSocket()
    other_room = FakeWebSocket()
    registry.connect(7, 21, target)
    registry.connect(8, 21, other_room)

    asyncio.run(registry.broadcast(7, {"type": "presence_changed"}))
    asyncio.run(registry.close_user(7, 21))

    assert target.sent == [{"type": "presence_changed"}]
    assert target.closed[0][0] == 4403
    assert other_room.closed == []
