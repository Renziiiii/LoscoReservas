"""Security response headers (security-audit finding 4 + 11 partial).

Middleware (registered in create_app) that adds to every response:

- X-Content-Type-Options: nosniff — the browser obeys the declared
  Content-Type instead of sniffing (e.g. an uploaded "image" that is
  really JavaScript can no longer be executed as such).
- Referrer-Policy: same-origin — the app's URLs (which embed the iframe
  key) are not leaked to third parties via the Referer header.

and, for pages outside the /iframe embed (which is the only legitimately
embeddable surface — its CSP frame-ancestors is already set per-response
by app/iframe.py):

- X-Frame-Options: DENY — blocks clickjacking via hidden iframes.

HTML documents additionally carry a Content-Security-Policy in
Report-Only mode: nothing is blocked yet (base.html and each panel still
use inline scripts; enforcing script-src 'self' would break them), but
every violation is reported to POST /api/csp-report below and logged,
which is the evidence needed to move to an enforcing policy later.
"""

import logging

from fastapi import APIRouter, Request, Response
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint

logger = logging.getLogger("losco.security")

# Report-Only policy: observe what an enforcing CSP would block.
# - script-src allows unpkg.com (HTMX, base.html) and flags every inline
#   script (the XSS finding 5 lives in the ajustes panels).
# - style-src keeps 'unsafe-inline' (style attributes, not an XSS vector).
REPORT_ONLY_CSP = (
    "default-src 'self'; "
    "script-src 'self' https://unpkg.com; "
    "style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data:; "
    "connect-src 'self'; "
    "font-src 'self'; "
    "object-src 'none'; "
    "base-uri 'self'; "
    "form-action 'self'; "
    "report-uri /api/csp-report"
)


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    """Adds cheap, always-safe headers to every response; the Report-Only
    CSP goes only on HTML documents (bundles keep the cheap headers)."""

    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "same-origin"
        if not request.url.path.startswith("/iframe"):
            # The iframe embed is framed by Chatwoot by design (its own CSP
            # frame-ancestors comes from app/iframe.py); everything else is
            # never legitimately embedded.
            response.headers["X-Frame-Options"] = "DENY"
        content_type = response.headers.get("content-type", "")
        if content_type.startswith("text/html"):
            response.headers["Content-Security-Policy-Report-Only"] = REPORT_ONLY_CSP
        return response


router = APIRouter(prefix="/api", tags=["security"])


@router.post("/csp-report", status_code=204)
def csp_report(request: Request, report: dict):
    """Collector for Content-Security-Policy violations (Report-Only mode).

    The browser posts reports without credentials, so this stays public;
    it only logs — one WARNING line per violation lands in docker logs
    with the blocked URI and the page that triggered it."""
    entry = report.get("csp-report", report)
    logger.warning(
        "CSP violation: %s (directive: %s, document: %s)",
        entry.get("blocked-uri", "?"),
        entry.get("violated-directive", "?"),
        entry.get("document-uri", "?"),
    )
    return Response(status_code=204)
