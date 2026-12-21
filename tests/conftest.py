"""Shared fixtures: an isolated app instance with a temporary SQLite database."""

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app

TEST_USERS = "valen:testpass123"


@pytest.fixture(autouse=True)
def _limpiar_rate_limit():
    """El limiter de login es un singleton con storage en memoria: sin este
    reset, los logins de un test agotan el bucket compartido de la IP
    `testclient` y bloquean a los tests siguientes."""
    from app.rate_limit import limiter

    limiter.reset()
    yield


def _make_settings(tmp_path) -> Settings:
    return Settings(
        database_path=tmp_path / "reservas.db",
        users=TEST_USERS,
        jwt_secret="test-secret-0123456789abcdef0123456789abcdef",
        _env_file=None,
    )


@pytest.fixture()
def anon_client(tmp_path):
    """Booted app + TestClient WITHOUT authentication (for 401 checks)."""
    app = create_app(_make_settings(tmp_path))
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture()
def app_ytablas(tmp_path):
    """App booteada (lifespan corrió: tabla de estados semillada) + TestClient.
    App-level fixture (antes en test_estados.py) compartida con
    test_tags_panel_v2.py."""
    app = create_app(_make_settings(tmp_path))
    with TestClient(app) as test_client:
        yield app, test_client


@pytest.fixture()
def client(anon_client):
    """Same client, authenticated as the seeded test user."""
    response = anon_client.post(
        "/api/auth/login",
        data={"username": "valen", "password": "testpass123"},
    )
    assert response.status_code == 200, "login failed during fixture setup"
    anon_client.headers["Authorization"] = f"Bearer {response.json()['access_token']}"
    return anon_client


@pytest.fixture()
def db_path(tmp_path):
    return tmp_path / "reservas.db"
