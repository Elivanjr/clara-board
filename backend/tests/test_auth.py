from uuid import uuid4

from fastapi.testclient import TestClient

from app.main import app


def test_registration_login_and_protected_profile():
    client = TestClient(app)
    email = f"test.{uuid4().hex}@example.com"
    registration = client.post(
        "/auth/register",
        json={"nome": "Teste", "email": email.upper(), "senha": "senha-segura-123"},
    )
    assert registration.status_code == 201
    assert registration.json()["email"] == email
    assert "senha" not in registration.json()
    assert "senha_hash" not in registration.json()

    duplicate = client.post(
        "/auth/register",
        json={"nome": "Outro", "email": email.upper(), "senha": "senha-segura-123"},
    )
    assert duplicate.status_code == 409

    login = client.post(
        "/auth/login",
        json={"email": email.upper(), "senha": "senha-segura-123"},
    )
    assert login.status_code == 200
    token = login.json()["access_token"]
    profile = client.get("/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert profile.status_code == 200
    assert profile.json()["email"] == email
    assert "senha_hash" not in profile.json()


def test_authentication_rejects_missing_or_invalid_token():
    client = TestClient(app)
    assert client.get("/auth/me").status_code == 401
    assert client.get("/auth/me", headers={"Authorization": "Bearer invalid"}).status_code == 401


def test_registration_enforces_password_length():
    client = TestClient(app)
    for password in ("short7!", "x" * 129):
        response = client.post(
            "/auth/register",
            json={"nome": "Teste", "email": "length@example.com", "senha": password},
        )
        assert response.status_code == 422
