import asyncio

from app.services.event_bus import PostgresEventBus


def test_event_bus_decodes_object_payloads_only():
    assert PostgresEventBus._decode('{"type":"chat.message","room_id":7}') == {
        "type": "chat.message",
        "room_id": 7,
    }
    assert PostgresEventBus._decode("not-json") is None
    assert PostgresEventBus._decode("[]") is None


def test_event_bus_start_and_stop_are_idempotent():
    async def scenario():
        bus = PostgresEventBus()
        await bus.start()
        await bus.start()
        await bus.stop()
        await bus.stop()

    asyncio.run(scenario())


def test_event_bus_delivers_between_instances():
    async def scenario():
        publisher = PostgresEventBus()
        subscriber = PostgresEventBus()
        received = asyncio.Event()
        events = []

        async def handle(event):
            events.append(event)
            received.set()

        subscriber.subscribe(handle)
        await publisher.start()
        await subscriber.start()
        await asyncio.sleep(0.2)
        await asyncio.to_thread(publisher.publish, {"type": "test.event", "room_id": 42})
        await asyncio.wait_for(received.wait(), timeout=3)
        assert events[0]["type"] == "test.event"
        assert events[0]["room_id"] == 42
        assert isinstance(events[0]["_origin"], str)
        await publisher.stop()
        await subscriber.stop()

    asyncio.run(scenario())
