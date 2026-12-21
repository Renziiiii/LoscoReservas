"""Login rate limiting (security audit finding 3).

One slowapi limiter shared by both login endpoints (the API
`/api/auth/login` and the browser form `/login`), keyed by client IP with
in-memory storage — the deploy runs a single process, so in-memory is
sufficient; switch storage_uri to Redis if it ever grows workers.

The limit counts requests, not only failures: session tokens last hours,
so legit staff never hits 5 logins in 15 minutes. When the client is a
reverse proxy (production), every user shares the proxy IP and therefore
one bucket — acceptable at this scale.
"""

from slowapi import Limiter
from slowapi.util import get_remote_address

LOGIN_LIMIT = "5/15minutes"

limiter = Limiter(
    key_func=get_remote_address,
    storage_uri="memory://",
    # headers_enabled stays off: the 429 handler adds Retry-After itself,
    # and header injection chokes on endpoints that return Pydantic models
    # or raise HTTPException.
)
