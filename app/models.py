"""ORM models. `Reserva` implements the S7 field list verbatim:

"DB con: id,nombre,telefono,fecha, hora personas, estado, detalles, enviar
recordatorio,"

`created_at` / `updated_at` are a standard addition (audit), everything else is
exactly the user's list.
"""

from datetime import date, datetime, time

from sqlalchemy import Boolean, Date, ForeignKey, Integer, String, Text, Time, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class Configuracion(Base):
    """Single-row (id=1) runtime configuration edited in the admin panel
    (L19): messaging hours and WhatsApp template names live here, not in
    environment variables. Seeded from Settings defaults on first boot."""

    __tablename__ = "configuracion"

    id: Mapped[int] = mapped_column(primary_key=True, default=1)
    hora_confirmacion: Mapped[str] = mapped_column(String(5), default="09:00")
    hora_invitados: Mapped[str] = mapped_column(String(5), default="17:15")
    plantilla_confirmacion: Mapped[str] = mapped_column(String(120), default="reserva_confirmacion")
    plantilla_invitados: Mapped[str] = mapped_column(String(120), default="invitados_confirmacion")
    etiqueta_confirmada: Mapped[str] = mapped_column(String(120), default="Reserva confirmada")
    # tags-panel-v2 S2: the Chatwoot tag that triggers automated messages; the
    # estado whose `etiqueta_chatwoot` equals this value gates the cron.
    tag_disparadora: Mapped[str] = mapped_column(String(120), default="Reserva confirmada")
    # S13 (L57): minimum quiet hours before an automated template may go out.
    # If the reserva's WhatsApp conversation saw activity less than N hours
    # ago, the engine skips the template and leaves a private note instead.
    # 0 disables the requirement (historical behavior).
    horas_sin_interaccion: Mapped[int] = mapped_column(Integer, default=0)
    # resumen-diario S6: seats of the venue — the daily summary reads
    # "76% de 120 cap." from here. 120 is the value the operational board
    # was drawn with; it is edited in /ajustes, never an env var.
    aforo: Mapped[int] = mapped_column(Integer, default=120)
    # resumen-diario S5: estado (tag) that the "Marcar llegada" action of the
    # daily summary assigns. NULL = not configured, and the dashboard then
    # hides the action instead of guessing a state.
    estado_llegada: Mapped[str | None] = mapped_column(String(60), default=None)


class EstadoReserva(Base):
    """Configured reservation states (S3, odd/tasks/tags-estados-sync.md).

    Replaces the fixed `Estado = Literal[...]` of schemas.py as the single
    source of truth for which `Reserva.estado` values exist. Each state may
    map to a Chatwoot label (S4: `etiqueta_chatwoot`, None = no sync).

    tags-panel-v2 (S2/S6): the reminder engine no longer reads
    `envia_recordatorio` — the trigger tag in `Configuracion`
    (`tag_disparadora`, matched against `etiqueta_chatwoot`) decides which
    estado's reservas get the automated messages; the flag stays in the
    table for rollback but is not editable or consulted.

    `nombre` is the display name; `slug` is the stored value of
    `Reserva.estado` (immutable after creation). `es_base` marks the three
    migration seeds — display metadata only: since tags-panel-v2 S5 base
    states are deletable like any other (guarded only by reservas in use).
    """

    __tablename__ = "estados_reserva"

    id: Mapped[int] = mapped_column(primary_key=True)
    nombre: Mapped[str] = mapped_column(String(60), unique=True)
    slug: Mapped[str] = mapped_column(String(60), unique=True)
    etiqueta_chatwoot: Mapped[str | None] = mapped_column(String(120), nullable=True)
    color: Mapped[str | None] = mapped_column(String(20), nullable=True)
    envia_recordatorio: Mapped[bool] = mapped_column(Boolean, default=True)
    es_base: Mapped[bool] = mapped_column(Boolean, default=False)


class Sector(Base):
    """Configurable sector for reservations (S1/S2, odd/tasks/sector-ubicacion.md):
    source of truth for the `sector` select options. `slug` is the stored
    value of `Reserva.sector` (immutable after creation). Not seeded: an
    empty install shows an empty list."""

    __tablename__ = "sectores"

    id: Mapped[int] = mapped_column(primary_key=True)
    nombre: Mapped[str] = mapped_column(String(60), unique=True)
    slug: Mapped[str] = mapped_column(String(60), unique=True)
    orden: Mapped[int] = mapped_column(Integer, default=0)


class Ubicacion(Base):
    """Location inside a sector (S3: 'Ubicación dentro de cada sector').
    Options of the `ubicacion` select, filtered by the chosen sector.
    Unique per sector — the same slug may exist in two sectors."""

    __tablename__ = "ubicaciones"
    __table_args__ = (UniqueConstraint("sector_slug", "slug"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    sector_slug: Mapped[str] = mapped_column(String(60), index=True)
    nombre: Mapped[str] = mapped_column(String(60))
    slug: Mapped[str] = mapped_column(String(60))
    orden: Mapped[int] = mapped_column(Integer, default=0)


class Reserva(Base):
    __tablename__ = "reservas"

    id: Mapped[int] = mapped_column(primary_key=True)
    nombre: Mapped[str] = mapped_column(String(120))
    telefono: Mapped[str] = mapped_column(String(32))
    fecha: Mapped[date] = mapped_column(Date)
    hora: Mapped[time] = mapped_column(Time)
    personas: Mapped[int] = mapped_column(Integer, default=1)
    estado: Mapped[str] = mapped_column(String(20), default="pendiente")
    # S1 (sector-ubicacion): nullable text slugs, deliberately NOT foreign
    # keys — historical rows keep working and legacy Jinja pages that never
    # send them keep returning 201 (S6). Stored value: the slug of
    # `sectores`/`ubicaciones`; renaming an option does not rewrite history
    # (same trade-off as `estado`, L5).
    sector: Mapped[str | None] = mapped_column(String(60), nullable=True)
    ubicacion: Mapped[str | None] = mapped_column(String(60), nullable=True)
    # S8/S9/S10 (sector-ubicacion T7): seña en pesos enteros (>= 0, opcional,
    # vacío = sin seña) y motivo/etiqueta rápida (texto corto libre, máx 60,
    # vacío → None). Ambos opcionales como sector/ubicacion: sin los campos
    # el POST de las superficies legacy sigue dando 201 (S12). `detalles`
    # sigue siendo el único campo de notas operativas (S11, no se duplica).
    sena_abonada: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Total acordado de la reserva en pesos enteros (opcional, NULL = sin
    # total): lo mismo que `sena_abonada` — nullable, migración idempotente.
    total_acordado: Mapped[int | None] = mapped_column(Integer, nullable=True)
    motivo: Mapped[str | None] = mapped_column(String(60), nullable=True)
    detalles: Mapped[str | None] = mapped_column(Text, nullable=True)
    enviar_recordatorio: Mapped[bool] = mapped_column(Boolean, default=True)
    confirmacion_enviada_at: Mapped[datetime | None] = mapped_column(nullable=True)
    invitados_enviada_at: Mapped[datetime | None] = mapped_column(nullable=True)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())


# --- LoscoTask (T4, S10-corregida/S12/S13/S14) ---
# Tables are prefixed `tareas_` so they coexist with the reservas schema in
# the same SQLite+WAL database. Areas/tareas/personas are admin-managed
# (S13); checks are toggled by any authenticated user (S10-corregida) and
# every write appends a row to `tareas_evento` (S14) for future stats.


class TareaArea(Base):
    __tablename__ = "tareas_area"

    id: Mapped[int] = mapped_column(primary_key=True)
    nombre: Mapped[str] = mapped_column(String(120), unique=True)
    color: Mapped[str | None] = mapped_column(String(20), nullable=True)
    orden: Mapped[int] = mapped_column(Integer, default=0)
    created_by: Mapped[str] = mapped_column(String(60))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Tarea(Base):
    __tablename__ = "tareas_tarea"

    id: Mapped[int] = mapped_column(primary_key=True)
    area_id: Mapped[int] = mapped_column(
        ForeignKey("tareas_area.id", ondelete="RESTRICT"), index=True
    )
    nombre: Mapped[str] = mapped_column(String(120))
    resp: Mapped[str | None] = mapped_column(String(120), nullable=True)
    orden: Mapped[int] = mapped_column(Integer, default=0)
    # S25/S27 (L12): RFC 5545 RRULE content; NULL (or empty) = FREQ=DAILY.
    rrule: Mapped[str | None] = mapped_column(Text, nullable=True, default=None)
    # S30: archived tasks stay in the DB with their compliance history but
    # are hidden from working views; False = active.
    archivada: Mapped[bool] = mapped_column(Boolean, default=False)
    created_by: Mapped[str] = mapped_column(String(60))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class TareaCheck(Base):
    __tablename__ = "tareas_check"
    __table_args__ = (UniqueConstraint("tarea_id", "fecha"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    tarea_id: Mapped[int] = mapped_column(
        ForeignKey("tareas_tarea.id", ondelete="RESTRICT"), index=True
    )
    fecha: Mapped[date] = mapped_column(Date)
    hecho: Mapped[bool] = mapped_column(Boolean, default=False)
    actualizado_por: Mapped[str] = mapped_column(String(60))
    updated_at: Mapped[datetime] = mapped_column(
        server_default=func.now(), onupdate=func.now()
    )


class TareaEvento(Base):
    """Append-only completion log (S14): every check write inserts one row;
    the API never updates or deletes events."""

    __tablename__ = "tareas_evento"

    id: Mapped[int] = mapped_column(primary_key=True)
    tarea_id: Mapped[int] = mapped_column(
        ForeignKey("tareas_tarea.id", ondelete="RESTRICT"), index=True
    )
    fecha: Mapped[date] = mapped_column(Date)
    usuario: Mapped[str] = mapped_column(String(60))
    hecho: Mapped[bool] = mapped_column(Boolean)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class TareaPersona(Base):
    __tablename__ = "tareas_persona"

    id: Mapped[int] = mapped_column(primary_key=True)
    nombre: Mapped[str] = mapped_column(String(120), unique=True)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
