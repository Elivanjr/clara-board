import pytest
from fastapi.testclient import TestClient

from app import main


def test_health_reports_application_and_database(monkeypatch):
    monkeypatch.setattr(main, "check_database", lambda: True)

    response = main.health()

    assert response == {"status": "ok", "database": "ok"}


def test_health_reports_database_failure(monkeypatch):
    monkeypatch.setattr(main, "check_database", lambda: False)

    with pytest.raises(main.HTTPException) as error:
        main.health()

    assert error.value.status_code == 503
    assert error.value.detail == "database unavailable"


def test_frontend_is_served_by_the_api_origin():
    client = TestClient(main.app)

    page = client.get("/")
    bootstrap = client.get("/js/app.js")
    view_loader = client.get("/js/modules/view-loader.js")
    auth_view = client.get("/views/auth.html")
    lobby_view = client.get("/views/lobby.html")
    room_view = client.get("/views/room.html")
    denied_view = client.get("/views/denied.html")
    board_module = client.get("/js/modules/board.js")
    api_module = client.get("/js/modules/api.js")
    rooms_module = client.get("/js/modules/rooms.js")

    assert page.status_code == 200
    assert "C.L.A.R.A." in page.text
    assert '<script type="module" src="js/app.js"></script>' in page.text
    assert bootstrap.status_code == 200
    assert 'from "./modules/view-loader.js"' in bootstrap.text
    assert 'import("./modules/board.js")' in bootstrap.text
    assert view_loader.status_code == 200
    assert "loadViews" in view_loader.text
    for view in (auth_view, lobby_view, room_view, denied_view):
        assert view.status_code == 200
    assert board_module.status_code == 200
    assert "connectBoard" in board_module.text
    assert api_module.status_code == 200
    assert 'sessionStorage.getItem("clara-access-token")' in api_module.text
    assert rooms_module.status_code == 200
    assert "restoreLoginSession" in rooms_module.text
    assert "getCurrentUser" in rooms_module.text
    assert 'switchView(State.room ? "room" : "lobby")' in rooms_module.text
