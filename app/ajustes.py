"""DB-backed runtime configuration (L19): messaging hours and WhatsApp
template names are edited in the admin panel and persisted in SQLite —
they are NOT Docker env vars. Env values only seed the first boot.

T15: the `etiqueta_confirmada` column was added after initial deploys, so
we also provide an idempotent SQLite migration for existing databases.
"""

from sqlalchemy import text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session

from app.config import Settings
from app.models import Configuracion


def _asegurar_columna_rrule(engine: Engine) -> None:
    """Idempotent migration (L12/T6.1): add `rrule` to `tareas_tarea` for
    databases deployed before the recurrence feature. NULL means diaria,
    which keeps the pre-recurrence behavior intact."""
    with engine.begin() as conn:
        columns = [
            row[1]
            for row in conn.execute(text("PRAGMA table_info(tareas_tarea)")).fetchall()
        ]
        if columns and "rrule" not in columns:
            conn.execute(text("ALTER TABLE tareas_tarea ADD COLUMN rrule TEXT"))


def _asegurar_columna_archivada(engine: Engine) -> None:
    """Idempotent migration (S30): add `archivada` to `tareas_tarea` for
    databases deployed before the archive feature. DEFAULT 0 keeps every
    existing task active."""
    with engine.begin() as conn:
        columns = [
            row[1]
            for row in conn.execute(text("PRAGMA table_info(tareas_tarea)")).fetchall()
        ]
        if columns and "archivada" not in columns:
            conn.execute(
                text(
                    "ALTER TABLE tareas_tarea ADD COLUMN "
                    "archivada BOOLEAN NOT NULL DEFAULT 0"
                )
            )


def _asegurar_columna_etiqueta(engine: Engine) -> None:
    """Idempotent migration: add `etiqueta_confirmada` to `configuracion`
    if it is missing. SQLite's `create_all` does not ALTER existing tables,
    so deployed databases created before T15 need this."""
    with engine.begin() as conn:
        columns = [
            row[1]
            for row in conn.execute(text("PRAGMA table_info(configuracion)")).fetchall()
        ]
        if "etiqueta_confirmada" not in columns:
            conn.execute(
                text(
                    "ALTER TABLE configuracion ADD COLUMN etiqueta_confirmada "
                    "VARCHAR(120) NOT NULL DEFAULT 'Reserva confirmada'"
                )
            )


def _asegurar_columna_tag_disparadora(engine: Engine) -> None:
    """Idempotent migration (tags-panel-v2 T1): add `tag_disparadora` to
    `configuracion` for databases deployed before this feature. Same pattern
    as `_asegurar_columna_etiqueta`; the default keeps current behavior
    ("Reserva confirmada" maps to the seeded `confirmada` estado)."""
    with engine.begin() as conn:
        columns = [
            row[1]
            for row in conn.execute(text("PRAGMA table_info(configuracion)")).fetchall()
        ]
        if "tag_disparadora" not in columns:
            conn.execute(
                text(
                    "ALTER TABLE configuracion ADD COLUMN tag_disparadora "
                    "VARCHAR(120) NOT NULL DEFAULT 'Reserva confirmada'"
                )
            )


def _asegurar_columna_horas_sin_interaccion(engine: Engine) -> None:
    """Idempotent migration (S13/L57): add `horas_sin_interaccion` to
    `configuracion` for databases deployed before this feature. Default 0
    keeps current behavior (the requirement is disabled)."""
    with engine.begin() as conn:
        columns = [
            row[1]
            for row in conn.execute(text("PRAGMA table_info(configuracion)")).fetchall()
        ]
        if "horas_sin_interaccion" not in columns:
            conn.execute(
                text(
                    "ALTER TABLE configuracion ADD COLUMN horas_sin_interaccion "
                    "INTEGER NOT NULL DEFAULT 0"
                )
            )


def _asegurar_columna_aforo(engine: Engine) -> None:
    """Idempotent migration (resumen-diario S6): add `aforo` to
    `configuracion` for databases deployed before the daily summary. The
    default 120 reproduces the value the operational board was drawn with."""
    with engine.begin() as conn:
        columns = [
            row[1]
            for row in conn.execute(text("PRAGMA table_info(configuracion)")).fetchall()
        ]
        if "aforo" not in columns:
            conn.execute(
                text(
                    "ALTER TABLE configuracion ADD COLUMN aforo "
                    "INTEGER NOT NULL DEFAULT 120"
                )
            )


def _asegurar_columna_estado_llegada(engine: Engine) -> None:
    """Idempotent migration (resumen-diario S5): add the nullable
    `estado_llegada` (slug assigned by "Marcar llegada") for databases
    deployed before the daily summary. NULL means "not configured"."""
    with engine.begin() as conn:
        columns = [
            row[1]
            for row in conn.execute(text("PRAGMA table_info(configuracion)")).fetchall()
        ]
        if "estado_llegada" not in columns:
            conn.execute(
                text("ALTER TABLE configuracion ADD COLUMN estado_llegada VARCHAR(60)")
            )


def obtener_configuracion(session: Session, settings: Settings) -> Configuracion:
    """Return configuration row 1, seeding it from the env defaults on the
    first access (after that, the DB wins and the env is ignored)."""
    config = session.get(Configuracion, 1)
    if config is None:
        config = Configuracion(
            id=1,
            hora_confirmacion=settings.hora_confirmacion,
            hora_invitados=settings.hora_invitados,
            plantilla_confirmacion=settings.template_confirmacion,
            plantilla_invitados=settings.template_invitados,
            etiqueta_confirmada="Reserva confirmada",
            tag_disparadora="Reserva confirmada",
            horas_sin_interaccion=0,
            aforo=120,
            estado_llegada=None,
        )
        session.add(config)
        session.commit()
    return config
