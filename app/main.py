"""FastAPI application factory."""

import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI
from fastapi.staticfiles import StaticFiles
from slowapi.errors import RateLimitExceeded
from sqlalchemy.orm import sessionmaker

from app import models  # noqa: F401 — registers models on Base before create_all
from app.ajustes import (
    _asegurar_columna_aforo,
    _asegurar_columna_archivada,
    _asegurar_columna_estado_llegada,
    _asegurar_columna_etiqueta,
    _asegurar_columna_rrule,
    _asegurar_columna_horas_sin_interaccion,
    _asegurar_columna_tag_disparadora,
)
from app.config import Settings
from app.db import Base, make_engine
from app.auth import router as auth_router, get_current_user
from app.dash import (
    api_router as dash_api_router,
    login_rate_limit_handler,
    public_router as dash_public_router,
    router as dash_router,
)
from app.estados import asegurar_estados, router as estados_router
from app.iframe import router as iframe_router
from app.reservas import router as reservas_router
from app.sectores import asegurar_columnas_reserva, router as sectores_router
from app.rate_limit import limiter
from app.security_headers import SecurityHeadersMiddleware, router as security_router
from app.seed_tareas import asegurar_tareas
from app.session_renewal import SessionRenewalMiddleware
from app.tareas import router as tareas_router
from app.webhooks import router as webhooks_router


def _configurar_logging() -> None:
    """L40: uvicorn's default config only shows WARNING+ on the console,
    which silenced the daily job reports (losco.scheduler logs them at
    INFO). Give the app's `losco` loggers an INFO level and a stderr
    handler so every cron run leaves a trace in docker logs. Idempotent:
    safe across repeated create_app() calls (tests)."""
    losco = logging.getLogger("losco")
    losco.setLevel(logging.INFO)
    losco.propagate = False  # our handler already emits; avoid duplicates via root
    if not losco.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(
            logging.Formatter("%(asctime)s %(levelname)s %(name)s %(message)s")
        )
        losco.addHandler(handler)


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()
    _configurar_logging()
    engine = make_engine(settings.database_path)
    scheduler = None

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        nonlocal scheduler
        Base.metadata.create_all(engine)
        _asegurar_columna_rrule(engine)
        _asegurar_columna_archivada(engine)
        _asegurar_columna_etiqueta(engine)
        _asegurar_columna_tag_disparadora(engine)
        _asegurar_columna_horas_sin_interaccion(engine)
        # resumen-diario S5/S6: arrival tag and hall capacity.
        _asegurar_columna_aforo(engine)
        _asegurar_columna_estado_llegada(engine)
        asegurar_columnas_reserva(engine)
        asegurar_estados(engine, settings)
        asegurar_tareas(engine)
        from app.estados import backfill_colores
        backfill_colores(engine)
        if settings.scheduler_enabled:
            from app.scheduler import build_scheduler

            scheduler = build_scheduler(app, settings)
            app.state.scheduler = scheduler
            scheduler.start()
        yield
        if scheduler is not None:
            scheduler.shutdown(wait=False)
            app.state.scheduler = None

    app = FastAPI(
        title="LoscoReservas API",
        version="0.1.0",
        lifespan=lifespan,
    )
    app.state.engine = engine
    app.state.sessionmaker = sessionmaker(engine)
    app.state.settings = settings
    # Login rate limiting (slowapi): decorator-based, shared limiter + 429 handler.
    app.state.limiter = limiter
    app.add_exception_handler(RateLimitExceeded, login_rate_limit_handler)
    # Security headers (audit finding 4): nosniff/referrer-policy always,
    # X-Frame-Options DENY outside the iframe embed, Report-Only CSP on HTML.
    app.add_middleware(SecurityHeadersMiddleware)
    # Sliding sessions: near-expiry cookie tokens get a fresh Set-Cookie.
    app.add_middleware(SessionRenewalMiddleware)
    app.state.scheduler = None  # set by lifespan; dash reschedules it on /ajustes saves
    app.include_router(auth_router)
    app.include_router(security_router)
    app.include_router(dash_public_router)
    app.include_router(dash_router)
    app.include_router(dash_api_router)
    app.include_router(iframe_router)
    app.include_router(estados_router, dependencies=[Depends(get_current_user)])
    app.include_router(sectores_router, dependencies=[Depends(get_current_user)])
    app.include_router(webhooks_router)
    app.include_router(reservas_router, dependencies=[Depends(get_current_user)])
    app.include_router(tareas_router, dependencies=[Depends(get_current_user)])

    static_dir = Path(__file__).parent / "static"
    # html=True: sirve index.html para URLs de directorio (bundle del calendario en /static/calendar/).
    app.mount("/static", StaticFiles(directory=str(static_dir), html=True), name="static")

    @app.get("/api/health", tags=["meta"])
    def health() -> dict:
        """Liveness probe used by Docker and monitoring."""
        return {"status": "ok"}

    return app


app = create_app()
