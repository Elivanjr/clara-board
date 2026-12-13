from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

from fastapi.testclient import TestClient

from app.main import app


def account(client, label):
    email = f"{label}.{uuid4().hex}@example.com"
    client.post("/auth/register", json={"nome": label, "email": email, "senha": "senha-segura-123"}).raise_for_status()
    token = client.post("/auth/login", json={"email": email, "senha": "senha-segura-123"}).json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_room_creation_request_approval_and_admin_crud():
    client = TestClient(app)
    admin = account(client, "admin")
    guest = account(client, "guest")

    room_response = client.post("/rooms", json={"nome": "Grupo de estudos"}, headers=admin)
    assert room_response.status_code == 201
    room = room_response.json()
    assert room["nome"] == "Grupo de estudos"
    assert len(room["codigo"]) == 12
    assert client.get(f"/rooms/{room['codigo'].upper()}", headers=guest).status_code == 200
    assert client.post("/rooms", json={"nome": "Outra"}, headers=admin).status_code == 409
    assert client.get(f"/rooms/{room['codigo']}", headers=guest).status_code == 200

    request = client.post(f"/rooms/{room['codigo'].upper()}/requests", headers=guest)
    assert request.status_code == 201
    assert request.json()["nome"] == "guest"
    assert client.get(f"/rooms/{room['id']}/requests", headers=guest).status_code == 403
    requests = client.get(f"/rooms/{room['id']}/requests", headers=admin)
    assert requests.status_code == 200
    request_id = requests.json()[0]["id"]

    decision = client.post(f"/rooms/{room['id']}/requests/{request_id}/decision?approve=true", headers=admin)
    assert decision.status_code == 200
    assert decision.json()["status"] == "aprovada"
    assert client.post("/rooms", json={"nome": "Outra"}, headers=guest).status_code == 409

    updated = client.patch(f"/rooms/{room['id']}", json={"nome": "Novo nome"}, headers=admin)
    assert updated.status_code == 200
    assert updated.json()["nome"] == "Novo nome"
    assert client.delete(f"/rooms/{room['id']}", headers=guest).status_code == 403
    assert client.delete(f"/rooms/{room['id']}", headers=admin).status_code == 204
    assert client.get(f"/rooms/{room['codigo']}", headers=admin).status_code == 404


def test_user_can_restore_only_their_active_room_after_login():
    client = TestClient(app)
    admin = account(client, "restore-admin")
    participant = account(client, "restore-participant")
    outsider = account(client, "restore-outsider")
    room = client.post("/rooms", json={"nome": "Sala restaurada"}, headers=admin).json()

    assert client.get("/rooms/me/active").status_code == 401
    assert client.get("/rooms/me/active", headers=outsider).status_code == 404

    admin_room = client.get("/rooms/me/active", headers=admin)
    assert admin_room.status_code == 200
    assert admin_room.json() == {
        "id": room["id"],
        "codigo": room["codigo"],
        "nome": room["nome"],
        "papel": "administrador",
    }

    request = client.post(f"/rooms/{room['codigo']}/requests", headers=participant).json()
    approved = client.post(
        f"/rooms/{room['id']}/requests/{request['id']}/decision?approve=true",
        headers=admin,
    )
    assert approved.status_code == 200
    participant_room = client.get("/rooms/me/active", headers=participant)
    assert participant_room.status_code == 200
    assert participant_room.json()["papel"] == "participante"
    assert participant_room.json()["id"] == room["id"]

    assert client.post(f"/rooms/{room['id']}/leave", headers=admin).status_code == 204
    assert client.get("/rooms/me/active", headers=admin).status_code == 404
    assert client.get("/rooms/me/active", headers=participant).status_code == 404


def test_participant_can_read_only_their_join_request_status():
    client = TestClient(app)
    admin = account(client, "status-admin")
    applicant = account(client, "status-applicant")
    other = account(client, "status-other")
    room = client.post("/rooms", json={"nome": "Status de entrada"}, headers=admin).json()

    assert client.get(f"/rooms/{room['id']}/requests/me", headers=applicant).status_code == 404
    request = client.post(f"/rooms/{room['codigo']}/requests", headers=applicant).json()
    own_status = client.get(f"/rooms/{room['id']}/requests/me", headers=applicant)
    assert own_status.status_code == 200
    assert own_status.json()["id"] == request["id"]
    assert own_status.json()["status"] == "pendente"
    assert client.get(f"/rooms/{room['id']}/requests/me", headers=other).status_code == 404

    approved = client.post(
        f"/rooms/{room['id']}/requests/{request['id']}/decision?approve=true",
        headers=admin,
    )
    assert approved.status_code == 200
    assert client.get(f"/rooms/{room['id']}/requests/me", headers=applicant).json()["status"] == "aprovada"

    second_admin = account(client, "status-admin-second")
    second_room = client.post("/rooms", json={"nome": "Outra sala"}, headers=second_admin).json()
    rejected_request = client.post(f"/rooms/{second_room['codigo']}/requests", headers=other).json()
    rejected = client.post(
        f"/rooms/{second_room['id']}/requests/{rejected_request['id']}/decision?approve=false",
        headers=second_admin,
    )
    assert rejected.status_code == 200
    assert client.get(f"/rooms/{second_room['id']}/requests/me", headers=other).json()["status"] == "recusada"


def test_room_rejects_join_request_when_four_participants_are_already_members():
    client = TestClient(app)
    admin = account(client, "admin")
    members = [account(client, f"member{index}") for index in range(4)]
    room = client.post("/rooms", json={"nome": "Sala cheia"}, headers=admin).json()

    for member in members[:3]:
        request = client.post(f"/rooms/{room['codigo']}/requests", headers=member).json()
        response = client.post(
            f"/rooms/{room['id']}/requests/{request['id']}/decision?approve=true",
            headers=admin,
        )
        assert response.status_code == 200

    full_request = client.post(f"/rooms/{room['codigo']}/requests", headers=members[3])
    assert full_request.status_code == 409
    assert full_request.json()["detail"] == "room is full"


def test_concurrent_approvals_cannot_exceed_four_participants():
    client = TestClient(app)
    admin = account(client, "admin")
    room = client.post("/rooms", json={"nome": "Última vaga"}, headers=admin).json()

    existing_members = [account(client, f"existing{index}") for index in range(2)]
    applicants = [account(client, f"applicant{index}") for index in range(2)]
    for member in existing_members:
        request = client.post(f"/rooms/{room['codigo']}/requests", headers=member).json()
        approval = client.post(
            f"/rooms/{room['id']}/requests/{request['id']}/decision?approve=true",
            headers=admin,
        )
        assert approval.status_code == 200

    pending_ids = []
    for applicant in applicants:
        request = client.post(f"/rooms/{room['codigo']}/requests", headers=applicant).json()
        pending_ids.append(request["id"])

    barrier = Barrier(2)

    def approve(request_id):
        barrier.wait(timeout=5)
        with TestClient(app) as concurrent_client:
            return concurrent_client.post(
                f"/rooms/{room['id']}/requests/{request_id}/decision?approve=true",
                headers=admin,
            ).status_code

    with ThreadPoolExecutor(max_workers=2) as executor:
        statuses = list(executor.map(approve, pending_ids))

    assert sorted(statuses) == [200, 409]
