"""Session expiry UX (Valen report 2026-12-22): the SPA stays silently
broken when the JWT expires. Rules under the sliding-session fix:

- GET /login validates the cookie's token, not just its presence: an
  expired/invalid cookie shows the login form (and gets cleared) instead
  of bouncing back to the broken calendar.
- A valid cookie nearing expiry is silently renewed on any request
  (sliding session): the response carries a fresh Set-Cookie.
- Fresh sessions are not rewritten on every response.
- ?expiro=1 (SPA redirect after a 401) renders an explicit message.
"""

import jwt
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app

SECRET = "test-secret-0123456789abcdef0123456789abcdef"
USERS = "valen:testpass123"


def _settings(tmp_path, **extra) -> Settings:
    return Settings(
        database_path=tmp_path / "reservas.db",
        users=USERS,
        jwt_secret=SECRET,
        _env_file=None,
        **extra,
    )


def _token_vencido(username: str = "valen") -> str:
    """A token that expired an hour ago (same signing key/format as the
    app's create_access_token)."""
    from datetime import UTC, datetime, timedelta

    now = datetime.now(UTC)
    return jwt.encode(
        {"sub": username, "iat": now - timedelta(hours=9), "exp": now - timedelta(hours=1)},
        SECRET,
        algorithm="HS256",
    )


def test_login_page_with_expired_cookie_shows_form_and_clears(tmp_path):
    app = create_app(_settings(tmp_path))
    with TestClient(app) as client:
        client.cookies.set("losco_session", _token_vencido())
        response = client.get("/login", follow_redirects=False)
        # Before the fix this was a 303 to "/" — the user could not reach
        # the login form without a forced logout.
        assert response.status_code == 200
        assert "Ingresar" in response.text
        assert "losco_session" in response.headers.get("set-cookie", "").lower()


def test_login_page_with_valid_cookie_still_redirects(anon_client):
    anon_client.post("/login", data={"username": "valen", "password": "testpass123"})
    response = anon_client.get("/login", follow_redirects=False)
    assert response.status_code == 303
    assert response.headers["location"] == "/"


def test_login_page_with_expiro_param_shows_message(anon_client):
    response = anon_client.get("/login", params={"expiro": "1"})
    assert response.status_code == 200
    assert "Tu sesión venció" in response.text


def test_nearly_expired_cookie_is_renewed_on_request(tmp_path):
    """Sliding session: a token with < 2h left gets a fresh Set-Cookie on
    any authenticated request."""
    app = create_app(_settings(tmp_path, jwt_expire_minutes=1))
    with TestClient(app) as client:
        login = client.post(
            "/login", data={"username": "valen", "password": "testpass123"}
        )
        token = login.cookies["losco_session"]
        response = client.get("/api/auth/me")
        assert response.status_code == 200
        set_cookie = response.headers.get("set-cookie", "")
        assert "losco_session" in set_cookie.lower()
        # The renewed token is itself valid and extends the expiry.
        import time

        payload = jwt.decode(
            [c for c in set_cookie.split("losco_session=")][1].split(";")[0],
            SECRET,
            algorithms=["HS256"],
        )
        assert payload["exp"] - time.time() > 30
        # The old token still works until its own expiry (no forced logout).
        payload_viejo = jwt.decode(token, SECRET, algorithms=["HS256"])
        assert payload_viejo["sub"] == "valen"


def test_fresh_session_is_not_rewritten(client):
    """Default 8h sessions: responses do not carry a session Set-Cookie."""
    response = client.get("/api/auth/me")
    assert response.status_code == 200
    set_cookie = response.headers.get("set-cookie", "")
    assert "losco_session" not in set_cookie.lower()


def test_expired_token_gets_401_no_renewal(tmp_path):
    app = create_app(_settings(tmp_path))
    with TestClient(app) as client:
        client.cookies.set("losco_session", _token_vencido())
        response = client.get("/api/auth/me")
        assert response.status_code == 401
        assert "losco_session" not in response.headers.get("set-cookie", "").lower()
