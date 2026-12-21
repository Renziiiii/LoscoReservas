"""T3 auth tests (assumption A1: simple JWT login, users seeded from env).

Rules: valid login returns a bearer token; wrong credentials get 401; all
reservas endpoints reject anonymous access; /api/health stays public.
"""

def test_login_with_valid_credentials_returns_token(client):
    response = client.post(
        "/api/auth/login",
        data={"username": "valen", "password": "testpass123"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["token_type"] == "bearer"
    assert body["access_token"]


def test_login_with_wrong_password_returns_401(client):
    response = client.post(
        "/api/auth/login",
        data={"username": "valen", "password": "otra-cosa"},
    )
    assert response.status_code == 401


def test_login_with_unknown_user_returns_401(client):
    response = client.post(
        "/api/auth/login",
        data={"username": "intruso", "password": "testpass123"},
    )
    assert response.status_code == 401


def test_reservas_endpoints_reject_anonymous_access(anon_client):
    assert anon_client.get("/api/reservas").status_code == 401
    payload = {
        "nombre": "X",
        "telefono": "+5491155551234",
        "fecha": "2026-03-20",
        "hora": "21:30",
        "personas": 2,
    }
    assert anon_client.post("/api/reservas", json=payload).status_code == 401
    assert anon_client.patch("/api/reservas/1", json={"personas": 3}).status_code == 401
    assert anon_client.delete("/api/reservas/1").status_code == 401


def test_health_stays_public(anon_client):
    assert anon_client.get("/api/health").status_code == 200


def test_me_returns_current_user(client):
    response = client.get("/api/auth/me")
    assert response.status_code == 200
    body = response.json()
    assert body["username"] == "valen"
    assert body["is_admin"] is False


def test_me_rejects_garbage_token(anon_client):
    anon_client.headers["Authorization"] = "Bearer no-es-un-jwt"
    assert anon_client.get("/api/auth/me").status_code == 401


def test_me_returns_is_admin_true_for_admin(tmp_path):
    from fastapi.testclient import TestClient

    from app.config import Settings
    from app.main import create_app

    app = create_app(
        Settings(
            database_path=tmp_path / "reservas.db",
            users="valen:testpass123",
            admins="valen",
            jwt_secret="test-secret-0123456789abcdef0123456789abcdef",
            _env_file=None,
        )
    )
    with TestClient(app) as client:
        login = client.post(
            "/api/auth/login",
            data={"username": "valen", "password": "testpass123"},
        )
        assert login.status_code == 200
        client.headers["Authorization"] = f"Bearer {login.json()['access_token']}"
        response = client.get("/api/auth/me")
        assert response.status_code == 200
        assert response.json() == {"username": "valen", "is_admin": True}


def test_login_rate_limited_after_repeated_attempts(anon_client):
    """Lockout: 5 intentos al endpoint de login (exitos o fallas) agotan
    el bucket por IP; el 6to intento, aunque las credenciales sean
    correctas, recibe 429 con Retry-After."""
    for _ in range(5):
        response = anon_client.post(
            "/api/auth/login",
            data={"username": "valen", "password": "mala"},
        )
        assert response.status_code == 401
    response = anon_client.post(
        "/api/auth/login",
        data={"username": "valen", "password": "testpass123"},
    )
    assert response.status_code == 429
    assert "Retry-After" in response.headers


def test_login_rate_limit_blocks_correct_credentials(anon_client):
    """El limite cuenta requests, no solo fallas: dos fallas + dos aciertos
    consumen el bucket igual que cuatro fallas."""
    for _ in range(2):
        assert anon_client.post(
            "/api/auth/login", data={"username": "valen", "password": "mala"}
        ).status_code == 401
    for _ in range(2):
        assert anon_client.post(
            "/api/auth/login",
            data={"username": "valen", "password": "testpass123"},
        ).status_code == 200
    for _ in range(1):
        assert anon_client.post(
            "/api/auth/login", data={"username": "valen", "password": "testpass123"}
        ).status_code == 200
    assert anon_client.post(
        "/api/auth/login", data={"username": "valen", "password": "testpass123"}
    ).status_code == 429


def test_browser_login_rate_limit_shows_page_error(anon_client):
    """El login del navegador (/login form) comparte el bucket por IP:
    agotado, responde 429 con la pagina de login y mensaje claro (no JSON
    crudo)."""
    for _ in range(5):
        response = anon_client.post(
            "/login", data={"username": "valen", "password": "mala"}
        )
        assert response.status_code == 200
    response = anon_client.post(
        "/login", data={"username": "valen", "password": "testpass123"}
    )
    assert response.status_code == 429
    assert "Demasiados intentos" in response.text


def test_login_page_brand_is_losco_only(client):
    """L14: la marca del login es sólo «Losco» — el título y el h1 no
    mencionan Reservas."""
    response = client.get("/login")
    assert response.status_code == 200
    html = response.text
    assert "Ingresar — Losco" in html
    assert "Reservas" not in html
