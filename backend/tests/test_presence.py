from uuid import uuid4

from fastapi.testclient import TestClient

from app.main import app


def account(client, label):
    email = f"{label}.{uuid4().hex}@example.com"
    client.post("/auth/register", json={"nome": label, "email": email, "senha": "senha-segura-123"}).raise_for_status()
    token = client.post("/auth/login", json={"email": email, "senha": "senha-segura-123"}).json()["access_token"]
    return {"Authorization": f"Bearer {token}"}, token


def room_with_member(client):
    admin, admin_token = account(client, "admin")
    member, member_token = account(client, "member")
    room = client.post("/rooms", json={"nome": "Sala de presença", "max_participantes": 4}, headers=admin).json()
    request = client.post(f"/rooms/{room['codigo']}/requests", headers=member).json()
    decision = client.post(
        f"/rooms/{room['id']}/requests/{request['id']}/decision?approve=true",
        headers=admin,
    )
    decision.raise_for_status()
    return room, admin, admin_token, member, member_token


def test_presence_websocket_lists_connected_members_and_member_can_leave():
    client = TestClient(app)
    room, admin, admin_token, member, member_token = room_with_member(client)

    with client.websocket_connect(f"/rooms/{room['id']}/presence?token={admin_token}"):
        with client.websocket_connect(f"/rooms/{room['id']}/presence?token={member_token}"):
            connected = client.get(f"/rooms/{room['id']}/participants", headers=admin)
            assert connected.status_code == 200
            assert {person["papel"] for person in connected.json()} == {"administrador", "participante"}

            assert client.post(f"/rooms/{room['id']}/leave", headers=member).status_code == 204
            remaining = client.get(f"/rooms/{room['id']}/participants", headers=admin)
            assert [person["papel"] for person in remaining.json()] == ["administrador"]


def test_admin_can_remove_member_and_non_admin_cannot():
    client = TestClient(app)
    room, admin, _admin_token, member, _member_token = room_with_member(client)
    member_id = client.get("/auth/me", headers=member).json()["id"]

    assert client.delete(f"/rooms/{room['id']}/participants/{member_id}", headers=member).status_code == 403
    assert client.delete(f"/rooms/{room['id']}/participants/{member_id}", headers=admin).status_code == 204
    assert client.get(f"/rooms/{room['id']}/participants", headers=member).status_code == 403


def test_admin_leaving_ends_room_and_removes_its_access():
    client = TestClient(app)
    room, admin, _admin_token, _member, _member_token = room_with_member(client)

    assert client.post(f"/rooms/{room['id']}/leave", headers=admin).status_code == 204
    assert client.get(f"/rooms/{room['codigo']}", headers=admin).status_code == 404
