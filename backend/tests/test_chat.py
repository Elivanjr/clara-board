from uuid import uuid4

from fastapi.testclient import TestClient

from app.main import app


def account(client, label):
    email = f"{label}.{uuid4().hex}@example.com"
    client.post("/auth/register", json={"nome": label, "email": email, "senha": "senha-segura-123"}).raise_for_status()
    token = client.post("/auth/login", json={"email": email, "senha": "senha-segura-123"}).json()["access_token"]
    return {"Authorization": f"Bearer {token}"}, token


def room_with_member(client):
    admin, admin_token = account(client, "chat-admin")
    member, member_token = account(client, "chat-member")
    room = client.post("/rooms", json={"nome": "Sala do chat", "max_participantes": 4}, headers=admin).json()
    request = client.post(f"/rooms/{room['codigo']}/requests", headers=member).json()
    client.post(f"/rooms/{room['id']}/requests/{request['id']}/decision?approve=true", headers=admin)
    return room, admin, admin_token, member, member_token


def test_chat_persists_history_broadcasts_and_isolates_members():
    client = TestClient(app)
    room, admin, admin_token, member, member_token = room_with_member(client)

    with client.websocket_connect(f"/rooms/{room['id']}/chat?token={admin_token}") as admin_socket:
        assert admin_socket.receive_json() == {"type": "chat_history", "messages": []}
        with client.websocket_connect(f"/rooms/{room['id']}/chat?token={member_token}") as member_socket:
            assert member_socket.receive_json() == {"type": "chat_history", "messages": []}
            member_socket.send_json({"type": "chat_message", "texto": "Olá, sala!"})
            event = member_socket.receive_json()
            assert event["type"] == "chat_message"
            assert event["message"]["texto"] == "Olá, sala!"
            assert admin_socket.receive_json() == event

    history = client.get(f"/rooms/{room['id']}/chat/messages", headers=admin)
    assert history.status_code == 200
    assert history.json()[0]["texto"] == "Olá, sala!"

    outsider, outsider_token = account(client, "chat-outsider")
    assert client.get(f"/rooms/{room['id']}/chat/messages", headers=outsider).status_code == 403
    with client.websocket_connect(f"/rooms/{room['id']}/chat?token={admin_token}") as socket:
        history_event = socket.receive_json()
        assert len(history_event["messages"]) == 1
    assert client.get(f"/rooms/{room['id']}/chat/messages", headers=member).json()[0]["usuario_id"] > 0


def test_chat_rejects_empty_and_long_messages_but_accepts_emoji():
    client = TestClient(app)
    room, _admin, admin_token, _member, _member_token = room_with_member(client)
    with client.websocket_connect(f"/rooms/{room['id']}/chat?token={admin_token}") as socket:
        assert socket.receive_json()["type"] == "chat_history"
        for text in ("", "x" * 256):
            socket.send_json({"type": "chat_message", "texto": text})
            assert socket.receive_json() == {"type": "error", "detail": "invalid chat message"}
        socket.send_json({"type": "chat_message", "texto": "mensagem 😀🎉"})
        accepted = socket.receive_json()
        assert accepted["type"] == "chat_message"
        assert accepted["message"]["texto"] == "mensagem 😀🎉"
    assert client.get(f"/rooms/{room['id']}/chat/messages", headers=_admin).json()[0]["texto"] == "mensagem 😀🎉"
