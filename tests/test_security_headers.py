"""Security headers middleware (security-audit finding 4 + 11).

Rules: every response carries nosniff and Referrer-Policy; pages outside
/iframe get X-Frame-Options DENY (they are never legitimately embedded);
/iframe responses get an enforcing frame-ancestors built from
LOSCO_IFRAME_ORIGINS; HTML responses carry a Content-Security-Policy in
Report-Only mode whose violations are logged by POST /api/csp-report.
"""


def test_every_response_gets_nosniff_and_referrer_policy(anon_client):
    for path in ("/login", "/api/health"):
        response = anon_client.get(path)
        assert response.headers["X-Content-Type-Options"] == "nosniff"
        assert response.headers["Referrer-Policy"] == "same-origin"


def test_non_iframe_pages_get_frame_options_deny(anon_client):
    response = anon_client.get("/login")
    assert response.headers["X-Frame-Options"] == "DENY"


def test_iframe_paths_get_frame_ancestors_not_deny(anon_client):
    """The iframe routes are the only legitimately embeddable pages: they
    must NOT carry X-Frame-Options (it would block Chatwoot's embed) and
    must carry an enforcing frame-ancestors from LOSCO_IFRAME_ORIGINS."""
    response = anon_client.get("/iframe/app")
    assert "X-Frame-Options" not in response.headers
    assert "frame-ancestors" in response.headers["Content-Security-Policy"]


def test_iframe_frame_ancestors_respects_configured_origins(tmp_path):
    from fastapi.testclient import TestClient

    from app.config import Settings
    from app.main import create_app

    app = create_app(
        Settings(
            database_path=tmp_path / "reservas.db",
            users="valen:testpass123",
            jwt_secret="test-secret-0123456789abcdef0123456789abcdef",
            iframe_origins="https://chat.losco.com.ar",
            _env_file=None,
        )
    )
    with TestClient(app) as client:
        response = client.get("/iframe/app")
        assert response.headers["Content-Security-Policy"] == (
            "frame-ancestors https://chat.losco.com.ar"
        )


def test_html_responses_get_csp_report_only(anon_client):
    response = anon_client.get("/login")
    csp = response.headers["Content-Security-Policy-Report-Only"]
    # The policy observes (never blocks) and reports violations to the
    # app's own collector.
    assert "script-src 'self' https://unpkg.com" in csp
    assert "report-uri /api/csp-report" in csp


def test_static_assets_do_not_get_report_only(anon_client):
    """Bundles and files keep only the cheap headers; the Report-Only CSP
    is for documents the browser renders."""
    response = anon_client.get("/api/health")
    assert "Content-Security-Policy-Report-Only" not in response.headers


def test_csp_report_endpoint_accepts_and_logs(anon_client, caplog):
    report = {
        "csp-report": {
            "document-uri": "https://reservas.loscobar.com.ar/ajustes",
            "violated-directive": "script-src 'self'",
            "blocked-uri": "https://malvado.example/x.js",
        }
    }
    response = anon_client.post("/api/csp-report", json=report)
    assert response.status_code == 204
    assert "malvado.example" in caplog.text
