"""Sliding sessions (Valen report 2026-12-22): renew the cookie silently.

Any request that arrives with a still-valid `losco_session` cookie whose
token expires within RENEW_THRESHOLD gets a fresh Set-Cookie in the
response (full jwt_expire_minutes again). Users never see the login again
while they keep using the app; the session only expires after a full
idle window of jwt_expire_minutes.

- Only cookie sessions are renewed; Bearer-token API clients keep their
  fixed expiry (the iframe uses its own key, unaffected).
- Expired or invalid tokens are left untouched: the endpoint's own auth
  answers 401 and the SPA redirects to /login.
"""

from datetime import UTC, datetime

import jwt
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import Response

from app.auth import create_access_token

# Renew when less than 2 hours of token life remain.
RENEW_THRESHOLD_SECONDS = 2 * 60 * 60


def _segundos_restantes(token: str, secret: str) -> int | None:
    try:
        payload = jwt.decode(token, secret, algorithms=["HS256"])
    except jwt.PyJWTError:
        return None
    exp = payload.get("exp")
    return int(exp - datetime.now(UTC).timestamp()) if isinstance(exp, (int, float)) else None


class SessionRenewalMiddleware(BaseHTTPMiddleware):
    """Renews near-expiry cookie sessions; never blocks or alters a
    response otherwise."""

    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        # Import here: dash imports auth, this module imports auth — dash's
        # SESSION_COOKIE lives there and importing at module level would be
        # circular only through dash, not through auth. Direct import is
        # safe (dash does not import this module).
        from app.dash import SESSION_COOKIE

        response = await call_next(request)
        token = request.cookies.get(SESSION_COOKIE)
        if token is None:
            return response
        settings = request.app.state.settings
        restantes = _segundos_restantes(token, settings.jwt_secret)
        if restantes is None or restantes <= 0:
            # The payload user is re-checked implicitly at renewal only via
            # user_map below; an expired token is the endpoint's problem.
            return response
        if restantes >= RENEW_THRESHOLD_SECONDS:
            return response
        try:
            username = jwt.decode(token, settings.jwt_secret, algorithms=["HS256"]).get("sub")
        except jwt.PyJWTError:
            return response
        if username not in settings.user_map:
            return response
        nuevo = create_access_token(settings, username)
        response.set_cookie(
            SESSION_COOKIE,
            nuevo,
            httponly=True,
            samesite="lax",
            max_age=settings.jwt_expire_minutes * 60,
        )
        return response
