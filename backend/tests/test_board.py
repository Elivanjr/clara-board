from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app.main import app


def account(client, label):
    email = f"{label}.{uuid4().hex}@example.com"
    client.post("/auth/register", json={"nome": label, "email": email, "senha": "senha-segura-123"}).raise_for_status()
    token = client.post("/auth/login", json={"email": email, "senha": "senha-segura-123"}).json()["access_token"]
    return {"Authorization": f"Bearer {token}"}, token


def room_with_member(client):
    admin, admin_token = account(client, "board-admin")
    member, member_token = account(client, "board-member")
    room = client.post("/rooms", json={"nome": "Sala da lousa", "max_participantes": 4}, headers=admin).json()
    request = client.post(f"/rooms/{room['codigo']}/requests", headers=member).json()
    client.post(
        f"/rooms/{room['id']}/requests/{request['id']}/decision?approve=true",
        headers=admin,
    ).raise_for_status()
    return room, admin, admin_token, member, member_token


def test_board_operations_are_persisted_idempotent_and_scoped_to_room():
    client = TestClient(app)
    room, _admin, admin_token, member, member_token = room_with_member(client)
    operation = {
        "tool": "brush",
        "points": [{"x": 0.1, "y": 0.2}, {"x": 0.4, "y": 0.5}],
        "color": "#123ABC",
        "size": 5,
    }
    client_id = str(uuid4())

    with client.websocket_connect(f"/rooms/{room['id']}/board?token={admin_token}") as admin_socket:
        assert admin_socket.receive_json() == {"type": "board_snapshot", "operations": []}
        with client.websocket_connect(f"/rooms/{room['id']}/board?token={member_token}") as socket:
            assert socket.receive_json() == {"type": "board_snapshot", "operations": []}
            assert admin_socket.receive_json() == {"type": "presence_changed"}
            envelope = {"type": "operation", "client_id": client_id, "operation": operation}
            socket.send_json(envelope)
            first_event = socket.receive_json()
            assert first_event["type"] == "board_operation"
            assert first_event["operation"]["operation"] == operation
            assert admin_socket.receive_json() == first_event

            socket.send_json(envelope)
            second_event = socket.receive_json()
            assert second_event == first_event
            assert admin_socket.receive_json() == first_event

    history = client.get(f"/rooms/{room['id']}/board/operations", headers=member)
    assert history.status_code == 200
    assert len(history.json()) == 1
    assert history.json()[0]["client_id"] == client_id

    with client.websocket_connect(f"/rooms/{room['id']}/board?token={member_token}") as reconnected:
        snapshot = reconnected.receive_json()
        assert snapshot["type"] == "board_snapshot"
        assert [entry["client_id"] for entry in snapshot["operations"]] == [client_id]

    other_admin, _ = account(client, "other-board-admin")
    other_room = client.post("/rooms", json={"nome": "Outra sala", "max_participantes": 4}, headers=other_admin).json()
    assert client.get(f"/rooms/{other_room['id']}/board/operations", headers=other_admin).json() == []
    assert client.get(f"/rooms/{other_room['id']}/board/operations", headers=member).status_code == 403


def test_board_previews_are_broadcast_live_and_only_final_operation_is_persisted():
    client = TestClient(app)
    room, _admin, admin_token, member, member_token = room_with_member(client)
    client_id = str(uuid4())

    with client.websocket_connect(f"/rooms/{room['id']}/board?token={admin_token}") as admin_socket:
        admin_socket.receive_json()
        with client.websocket_connect(f"/rooms/{room['id']}/board?token={member_token}") as member_socket:
            member_socket.receive_json()
            admin_socket.receive_json()  # presence_changed

            preview = {
                "type": "board_preview",
                "client_id": client_id,
                "sequence": 0,
                "operation": {
                    "tool": "brush",
                    "points": [{"x": 0.1, "y": 0.2}, {"x": 0.2, "y": 0.3}],
                    "color": "#123ABC",
                    "size": 0.01,
                },
            }
            member_socket.send_json(preview)
            preview_event = member_socket.receive_json()
            assert preview_event["type"] == "board_preview"
            assert preview_event["client_id"] == client_id
            assert preview_event["sequence"] == 0
            assert preview_event["usuario_id"] > 0
            assert preview_event["operation"] == preview["operation"]
            assert admin_socket.receive_json() == preview_event
            assert client.get(f"/rooms/{room['id']}/board/operations", headers=member).json() == []

            final_operation = {
                "tool": "brush",
                "points": [
                    {"x": 0.1, "y": 0.2},
                    {"x": 0.2, "y": 0.3},
                    {"x": 0.4, "y": 0.5},
                ],
                "color": "#123ABC",
                "size": 5,
            }
            member_socket.send_json({
                "type": "operation",
                "client_id": client_id,
                "operation": final_operation,
            })
            committed = member_socket.receive_json()
            assert committed["type"] == "board_operation"
            assert committed["operation"]["operation"] == final_operation
            assert admin_socket.receive_json() == committed

    history = client.get(f"/rooms/{room['id']}/board/operations", headers=member).json()
    assert len(history) == 1
    assert history[0]["client_id"] == client_id


def test_board_cursors_are_broadcast_without_persistence():
    client = TestClient(app)
    room, _admin, admin_token, member, member_token = room_with_member(client)

    with client.websocket_connect(f"/rooms/{room['id']}/board?token={admin_token}") as admin_socket:
        admin_socket.receive_json()
        with client.websocket_connect(f"/rooms/{room['id']}/board?token={member_token}") as member_socket:
            member_socket.receive_json()
            admin_socket.receive_json()
            member_socket.send_json({
                "type": "board_cursor",
                "position": {"x": 0.25, "y": 0.75},
                "visible": True,
            })
            cursor_event = member_socket.receive_json()
            assert cursor_event["type"] == "board_cursor"
            assert cursor_event["usuario_nome"] == "board-member"
            assert cursor_event["position"] == {"x": 0.25, "y": 0.75}
            assert admin_socket.receive_json() == cursor_event

            member_socket.send_json({"type": "board_cursor", "position": None, "visible": False})
            hidden_event = member_socket.receive_json()
            assert hidden_event["visible"] is False
            assert admin_socket.receive_json() == hidden_event

    assert client.get(f"/rooms/{room['id']}/board/operations", headers=member).json() == []


def test_board_rejects_invalid_operation_without_persisting_it():
    client = TestClient(app)
    room, _admin, _admin_token, member, member_token = room_with_member(client)

    with client.websocket_connect(f"/rooms/{room['id']}/board?token={member_token}") as socket:
        socket.receive_json()
        socket.send_json({
            "type": "board_preview",
            "client_id": str(uuid4()),
            "sequence": 0,
            "operation": {
                "tool": "brush",
                "points": [{"x": 2, "y": 0}],
                "color": "red",
                "size": 5,
            },
        })
        assert socket.receive_json() == {"type": "error", "detail": "invalid board operation"}
        socket.send_json({
            "type": "operation",
            "client_id": str(uuid4()),
            "operation": {"tool": "brush", "points": [{"x": 2, "y": 0}], "color": "red", "size": 5},
        })
        assert socket.receive_json() == {"type": "error", "detail": "invalid board operation"}

    assert client.get(f"/rooms/{room['id']}/board/operations", headers=member).json() == []


def test_flashcard_can_be_created_and_edited_inline():
    client = TestClient(app)
    room, _admin, _admin_token, member, member_token = room_with_member(client)
    add_operation = {
        "tool": "flashcard",
        "action": "add",
        "card_id": "card-1",
        "position": {"x": 0.5, "y": 0.5},
        "title": "",
        "content": "",
        "accent": "#EC4899",
    }
    update_operation = {
        "tool": "flashcard",
        "action": "update",
        "card_id": "card-1",
        "position": {"x": 0.5, "y": 0.5},
        "title": "Load Balancer",
        "content": "Distribui o tráfego entre vários recursos.",
        "accent": "#EC4899",
    }

    with client.websocket_connect(f"/rooms/{room['id']}/board?token={member_token}") as socket:
        assert socket.receive_json() == {"type": "board_snapshot", "operations": []}
        socket.send_json({"type": "operation", "client_id": str(uuid4()), "operation": add_operation})
        added = socket.receive_json()
        assert added["type"] == "board_operation"
        assert added["operation"]["operation"] == add_operation

        socket.send_json({"type": "operation", "client_id": str(uuid4()), "operation": update_operation})
        updated = socket.receive_json()
        assert updated["type"] == "board_operation"
        assert updated["operation"]["operation"] == update_operation

        socket.send_json({
            "type": "operation",
            "client_id": str(uuid4()),
            "operation": {**update_operation, "title": "x" * 51},
        })
        assert socket.receive_json() == {"type": "error", "detail": "invalid board operation"}

    history = client.get(f"/rooms/{room['id']}/board/operations", headers=member)
    assert history.status_code == 200
    assert [entry["operation"] for entry in history.json()] == [add_operation, update_operation]


def test_text_element_can_be_created_edited_and_have_font_resized():
    client = TestClient(app)
    room, _admin, _admin_token, member, member_token = room_with_member(client)
    add_operation = {
        "tool": "flashcard",
        "action": "add",
        "card_id": "text-1",
        "position": {"x": 0.3, "y": 0.4},
        "kind": "text",
        "text": "Ideia principal",
        "font_size": 24,
        "accent": "#EC4899",
        "width": 0.25,
    }
    update_operation = {
        "tool": "flashcard",
        "action": "update",
        "card_id": "text-1",
        "position": {"x": 0.35, "y": 0.45},
        "kind": "text",
        "text": "Ideia principal\ncomplemento",
        "font_size": 32,
        "accent": "#EC4899",
        "width": 0.25,
    }

    with client.websocket_connect(f"/rooms/{room['id']}/board?token={member_token}") as socket:
        assert socket.receive_json() == {"type": "board_snapshot", "operations": []}
        socket.send_json({"type": "operation", "client_id": str(uuid4()), "operation": add_operation})
        added = socket.receive_json()
        assert added["type"] == "board_operation"
        assert added["operation"]["operation"] == add_operation

        socket.send_json({"type": "operation", "client_id": str(uuid4()), "operation": update_operation})
        updated = socket.receive_json()
        assert updated["type"] == "board_operation"
        assert updated["operation"]["operation"] == update_operation

        socket.send_json({
            "type": "operation",
            "client_id": str(uuid4()),
            "operation": {**update_operation, "font_size": 500},
        })
        assert socket.receive_json() == {"type": "error", "detail": "invalid board operation"}

        socket.send_json({
            "type": "operation",
            "client_id": str(uuid4()),
            "operation": {**update_operation, "text": "x" * 501},
        })
        assert socket.receive_json() == {"type": "error", "detail": "invalid board operation"}

    history = client.get(f"/rooms/{room['id']}/board/operations", headers=member)
    assert history.status_code == 200
    assert [entry["operation"] for entry in history.json()] == [add_operation, update_operation]


def test_undo_redo_are_limited_to_authors_and_follow_lifo_order():
    client = TestClient(app)
    room, _admin, admin_token, _member, member_token = room_with_member(client)
    operation = {
        "tool": "brush",
        "points": [{"x": 0.1, "y": 0.2}, {"x": 0.4, "y": 0.5}],
        "color": "#123ABC",
        "size": 5,
    }

    with client.websocket_connect(f"/rooms/{room['id']}/board?token={admin_token}") as admin_socket:
        admin_socket.receive_json()
        with client.websocket_connect(f"/rooms/{room['id']}/board?token={member_token}") as member_socket:
            member_socket.receive_json()
            admin_socket.receive_json()  # presence_changed

            member_socket.send_json({"type": "operation", "client_id": str(uuid4()), "operation": operation})
            first_drawing = member_socket.receive_json()
            admin_socket.receive_json()
            first_id = first_drawing["operation"]["id"]
            member_socket.send_json({"type": "operation", "client_id": str(uuid4()), "operation": operation})
            second_drawing = member_socket.receive_json()
            admin_socket.receive_json()
            second_id = second_drawing["operation"]["id"]

            admin_socket.send_json({
                "type": "operation",
                "client_id": str(uuid4()),
                "operation": {"tool": "history", "action": "undo", "target_id": second_id},
            })
            assert admin_socket.receive_json()["type"] == "error"

            member_socket.send_json({
                "type": "operation",
                "client_id": str(uuid4()),
                "operation": {"tool": "history", "action": "undo", "target_id": second_id},
            })
            undo_event = member_socket.receive_json()
            assert undo_event["operation"]["operation"] == {
                "tool": "history",
                "action": "undo",
                "target_id": second_id,
            }
            assert admin_socket.receive_json() == undo_event

            member_socket.send_json({
                "type": "operation",
                "client_id": str(uuid4()),
                "operation": {"tool": "history", "action": "undo", "target_id": first_id},
            })
            member_socket.receive_json()
            admin_socket.receive_json()

            member_socket.send_json({
                "type": "operation",
                "client_id": str(uuid4()),
                "operation": {"tool": "history", "action": "redo", "target_id": first_id},
            })
            redo_event = member_socket.receive_json()
            assert redo_event["operation"]["operation"]["action"] == "redo"
            assert admin_socket.receive_json() == redo_event

            member_socket.send_json({
                "type": "operation",
                "client_id": str(uuid4()),
                "operation": {"tool": "history", "action": "redo", "target_id": second_id},
            })
            assert member_socket.receive_json()["operation"]["operation"]["target_id"] == second_id
            admin_socket.receive_json()


def test_board_history_requires_room_membership():
    client = TestClient(app)
    room, _admin, _admin_token, _member, _member_token = room_with_member(client)
    outsider, outsider_token = account(client, "board-outsider")

    assert client.get(f"/rooms/{room['id']}/board/operations", headers=outsider).status_code == 403
    with pytest.raises(WebSocketDisconnect) as closed:
        with client.websocket_connect(f"/rooms/{room['id']}/board?token={outsider_token}"):
            pass
    assert closed.value.code == 4403


def test_gradient_brush_shape_update_and_flashcard_resize_are_persisted():
    client = TestClient(app)
    room, _admin, _admin_token, member, member_token = room_with_member(client)
    gradient_operation = {
        "tool": "brush",
        "points": [{"x": 0.1, "y": 0.1}, {"x": 0.3, "y": 0.3}],
        "color": "#1E1E24",
        "size": 4,
        "gradient": True,
        "color_b": "#E11D48",
    }
    resize_operation = {
        "tool": "flashcard",
        "action": "update",
        "card_id": "card-1",
        "position": {"x": 0.2, "y": 0.2},
        "width": 0.35,
        "height": 0.25,
    }
    shape_operation = {
        "tool": "shape",
        "shape": "rect",
        "start": {"x": 0.1, "y": 0.1},
        "end": {"x": 0.3, "y": 0.3},
        "color": "#2563EB",
        "size": 3,
    }
    shape_update = {
        "tool": "shape_update",
        "target_id": 1,
        "start": {"x": 0.2, "y": 0.2},
        "end": {"x": 0.5, "y": 0.6},
    }

    with client.websocket_connect(f"/rooms/{room['id']}/board?token={member_token}") as socket:
        assert socket.receive_json() == {"type": "board_snapshot", "operations": []}

        socket.send_json({
            "type": "operation",
            "client_id": str(uuid4()),
            "operation": {**gradient_operation, "color_b": None},
        })
        assert socket.receive_json() == {"type": "error", "detail": "invalid board operation"}

        socket.send_json({
            "type": "board_preview",
            "client_id": str(uuid4()),
            "sequence": 0,
            "operation": {
                "tool": "brush",
                "points": [{"x": 0.1, "y": 0.1}],
                "color": "#1E1E24",
                "size": 0.01,
                "gradient": True,
            },
        })
        assert socket.receive_json() == {"type": "error", "detail": "invalid board operation"}

        for operation in (gradient_operation, resize_operation):
            socket.send_json({"type": "operation", "client_id": str(uuid4()), "operation": operation})
            event = socket.receive_json()
            assert event["type"] == "board_operation"
            assert event["operation"]["operation"] == operation

        socket.send_json({"type": "operation", "client_id": str(uuid4()), "operation": shape_operation})
        shape_event = socket.receive_json()
        assert shape_event["type"] == "board_operation"
        assert shape_event["operation"]["operation"] == shape_operation
        shape_update["target_id"] = shape_event["operation"]["id"]

        socket.send_json({"type": "operation", "client_id": str(uuid4()), "operation": shape_update})
        update_event = socket.receive_json()
        assert update_event["operation"]["operation"] == shape_update

        socket.send_json({
            "type": "operation",
            "client_id": str(uuid4()),
            "operation": {**resize_operation, "width": 1.2},
        })
        assert socket.receive_json() == {"type": "error", "detail": "invalid board operation"}

    history = client.get(f"/rooms/{room['id']}/board/operations", headers=member)
    assert history.status_code == 200
    operations = [entry["operation"] for entry in history.json()]
    assert operations[0:2] == [gradient_operation, resize_operation]
    assert operations[2] == shape_operation
    assert operations[3] == shape_update
