"""Sectores y ubicaciones configurables (T1, odd/tasks/sector-ubicacion.md).

Las tablas `sectores` y `ubicaciones` son la fuente de verdad de las
opciones de los selects del formulario de reserva (S1/S3): cada ubicación
cuelga de un `sector_slug`. La validación del par sector/ubicación sigue la
misma semántica que `estado_valido` en app/estados.py: vacío/None → None,
slug desconocido → 422 con la lista de configurados.

El módulo también trae la migración idempotente `asegurar_columnas_reserva`
para bases creadas antes del feature (SQLite no altera tablas existentes en
`create_all`), llamada desde el lifespan de app/main.py.
"""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session
from sqlalchemy import text

from app.db import get_session
from app.models import Reserva, Sector, Ubicacion

router = APIRouter(prefix="/api/sectores", tags=["sectores"])


# --- Migración (T1, T7) ---

# Columnas añadidas a `reservas` por features posteriores a la tabla base:
# T1 agregó los slugs sector/ubicacion; T7 (S8–S10) agregó sena_abonada
# (Integer, pesos) y motivo (String(60)). `create_all` no altera tablas
# existentes en SQLite, así que cada una se agrega con ALTER solo si falta.
_COLUMNAS_RESERVA: dict[str, str] = {
    "sector": "VARCHAR(60)",
    "ubicacion": "VARCHAR(60)",
    "sena_abonada": "INTEGER",
    "motivo": "VARCHAR(60)",
    "total_acordado": "INTEGER",
}


def asegurar_columnas_reserva(engine: Engine) -> None:
    """Idempotent migration: add the post-base `reservas` columns
    (sector/ubicacion slugs, sena_abonada, motivo — all nullable) if
    missing. Same PRAGMA pattern as app/ajustes.py `_asegurar_columna_*`;
    ALTER ... ADD COLUMN never touches existing rows (they stay NULL)."""
    with engine.begin() as conn:
        columns = {
            row[1]
            for row in conn.execute(text("PRAGMA table_info(reservas)")).fetchall()
        }
        for nombre, tipo in _COLUMNAS_RESERVA.items():
            if nombre not in columns:
                conn.execute(
                    text(f"ALTER TABLE reservas ADD COLUMN {nombre} {tipo}")
                )


# --- Validación del par sector/ubicación (misma semántica que estado_valido) ---


def _normalizar(value: str | None) -> str | None:
    """'' / None -> None; trimmed lowercased slug otherwise."""
    if value is None:
        return None
    return value.strip().lower() or None


def validar_par_sector_ubicacion(
    session: Session, sector: str | None, ubicacion: str | None
) -> tuple[str | None, str | None]:
    """Validated (sector_slug, ubicacion_slug) pair, or HTTPException 422.

    - vacío/None en ambos → (None, None);
    - ubicación sin sector → 422 'elegí un sector';
    - sector desconocido → 422 con la lista de configurados;
    - ubicación que no pertenece al sector → 422 (S7).
    """
    sector_slug = _normalizar(sector)
    ubicacion_slug = _normalizar(ubicacion)
    if not sector_slug and not ubicacion_slug:
        return None, None
    if not sector_slug:
        raise HTTPException(
            status_code=422, detail="elegí un sector para asignar una ubicación"
        )
    if session.scalar(select(Sector).where(Sector.slug == sector_slug)) is None:
        disponibles = [s for (s,) in session.execute(select(Sector.slug))]
        raise HTTPException(
            status_code=422,
            detail=(
                f"sector desconocido: {sector_slug!r}. Sectores configurados: "
                f"{', '.join(disponibles) or '(ninguno)'}"
            ),
        )
    if not ubicacion_slug:
        return sector_slug, None
    pertenece = session.scalar(
        select(Ubicacion).where(
            Ubicacion.sector_slug == sector_slug, Ubicacion.slug == ubicacion_slug
        )
    )
    if pertenece is None:
        raise HTTPException(
            status_code=422,
            detail=(
                f"la ubicación {ubicacion_slug!r} no pertenece al sector "
                f"{sector_slug!r}"
            ),
        )
    return sector_slug, ubicacion_slug


def ubicacion_pertenece_al_sector(
    session: Session, sector_slug: str | None, ubicacion_slug: str | None
) -> bool:
    """True when the pair is a configured (sector, ubicación) — used by the
    PATCH path to decide whether a stored ubicación survives a sector change
    (S7: limpia la que ya no corresponde, no falla)."""
    if not sector_slug or not ubicacion_slug:
        return False
    return (
        session.scalar(
            select(Ubicacion).where(
                Ubicacion.sector_slug == sector_slug,
                Ubicacion.slug == ubicacion_slug,
            )
        )
        is not None
    )


# --- Helpers de filas ---


def _fila_sector(sector: Sector, ubicaciones: list[Ubicacion]) -> dict:
    return {
        "id": sector.id,
        "nombre": sector.nombre,
        "slug": sector.slug,
        "orden": sector.orden,
        "ubicaciones": [
            {
                "id": u.id,
                "sector_slug": u.sector_slug,
                "nombre": u.nombre,
                "slug": u.slug,
                "orden": u.orden,
            }
            for u in ubicaciones
        ],
    }


def _slug_de(nombre: str) -> str:
    """Display name -> stored slug (same convention as app/estados.py)."""
    import re as _re

    texto = (nombre or "").strip().lower()
    return _re.sub(r"\s+", "-", texto) or "sector"


def _sector_por_slug(session: Session, slug: str) -> Sector:
    sector = session.scalar(select(Sector).where(Sector.slug == slug))
    if sector is None:
        raise HTTPException(status_code=404, detail="sector no encontrado")
    return sector


def _campo_nombre_saneado(value: str, entidad: str) -> str:
    nombre = (value or "").strip()
    if not nombre or len(nombre) > 60:
        raise HTTPException(
            status_code=422,
            detail=f"el nombre del {entidad} es obligatorio (máx 60 caracteres)",
        )
    return nombre


def _reservas_con_sector(session: Session, slug: str) -> int:
    return session.scalar(
        select(func.count()).select_from(Reserva).where(Reserva.sector == slug)
    )


def _reservas_con_ubicacion(session: Session, sector_slug: str, slug: str) -> int:
    return session.scalar(
        select(func.count())
        .select_from(Reserva)
        .where(Reserva.sector == sector_slug, Reserva.ubicacion == slug)
    )


# --- Endpoints ---


@router.get("", summary="Sectores configurados con sus ubicaciones anidadas")
def listar_sectores(session: Session = Depends(get_session)):
    sectores = session.scalars(select(Sector).order_by(Sector.orden, Sector.id)).all()
    ubicaciones = session.scalars(
        select(Ubicacion).order_by(Ubicacion.orden, Ubicacion.id)
    ).all()
    por_sector: dict[str, list[Ubicacion]] = {}
    for ubicacion in ubicaciones:
        por_sector.setdefault(ubicacion.sector_slug, []).append(ubicacion)
    return [_fila_sector(s, por_sector.get(s.slug, [])) for s in sectores]


@router.post("", status_code=201, summary="Crear un sector")
def crear_sector(payload: dict, session: Session = Depends(get_session)):
    nombre = _campo_nombre_saneado(payload.get("nombre") or "", "sector")
    slug = _slug_de(nombre)
    if session.scalar(select(Sector).where(Sector.slug == slug)):
        raise HTTPException(status_code=409, detail=f"ya existe el sector {slug!r}")
    sector = Sector(nombre=nombre, slug=slug, orden=int(payload.get("orden") or 0))
    session.add(sector)
    session.commit()
    session.refresh(sector)
    return _fila_sector(sector, [])


@router.patch("/{slug}", summary="Renombrar un sector (el slug es inmutable)")
def editar_sector(slug: str, payload: dict, session: Session = Depends(get_session)):
    sector = _sector_por_slug(session, slug)
    if "slug" in payload and payload["slug"] != slug:
        raise HTTPException(
            status_code=422,
            detail="el slug no se puede cambiar (es el valor almacenado de las reservas)",
        )
    if "nombre" in payload:
        nombre = _campo_nombre_saneado(payload["nombre"], "sector")
        # S7: `Sector.nombre` es UNIQUE — renombrar a un nombre ya usado
        # tiene que ser un 409 legible, no un IntegrityError (500).
        repetido = session.scalar(
            select(Sector).where(Sector.nombre == nombre, Sector.slug != slug)
        )
        if repetido is not None:
            raise HTTPException(
                status_code=409, detail=f"ya existe un sector llamado {nombre!r}"
            )
        sector.nombre = nombre
    if "orden" in payload:
        sector.orden = int(payload["orden"] or 0)
    session.commit()
    session.refresh(sector)
    return _fila_sector(sector, [])


@router.delete("/{slug}", summary="Eliminar un sector (sin reservas ni ubicaciones en uso)")
def eliminar_sector(slug: str, session: Session = Depends(get_session)):
    sector = _sector_por_slug(session, slug)
    if _reservas_con_sector(session, slug):
        raise HTTPException(
            status_code=409,
            detail=(
                f"el sector lo usan {_reservas_con_sector(session, slug)} reserva(s): "
                "reasignalas antes de eliminarlo"
            ),
        )
    ubicaciones = session.scalars(
        select(Ubicacion).where(Ubicacion.sector_slug == slug)
    ).all()
    for ubicacion in ubicaciones:
        if _reservas_con_ubicacion(session, slug, ubicacion.slug):
            raise HTTPException(
                status_code=409,
                detail=(
                    f"la ubicación {ubicacion.slug!r} está en uso por reservas: "
                    "no se puede eliminar el sector"
                ),
            )
    for ubicacion in ubicaciones:
        session.delete(ubicacion)
    session.delete(sector)
    session.commit()
    return {"eliminado": slug}


# --- Ubicaciones anidadas ---


@router.post("/{sector_slug}/ubicaciones", status_code=201, summary="Crear una ubicación en un sector")
def crear_ubicacion(
    sector_slug: str, payload: dict, session: Session = Depends(get_session)
):
    _sector_por_slug(session, sector_slug)
    nombre = _campo_nombre_saneado(payload.get("nombre") or "", "ubicación")
    slug = _slug_de(nombre)
    duplicada = session.scalar(
        select(Ubicacion).where(
            Ubicacion.sector_slug == sector_slug, Ubicacion.slug == slug
        )
    )
    if duplicada:
        raise HTTPException(
            status_code=409,
            detail=f"ya existe la ubicación {slug!r} en el sector {sector_slug!r}",
        )
    ubicacion = Ubicacion(
        sector_slug=sector_slug,
        nombre=nombre,
        slug=slug,
        orden=int(payload.get("orden") or 0),
    )
    session.add(ubicacion)
    session.commit()
    session.refresh(ubicacion)
    return {
        "id": ubicacion.id,
        "sector_slug": ubicacion.sector_slug,
        "nombre": ubicacion.nombre,
        "slug": ubicacion.slug,
        "orden": ubicacion.orden,
    }


@router.patch(
    "/{sector_slug}/ubicaciones/{slug}",
    summary="Renombrar una ubicación (el slug es inmutable)",
)
def editar_ubicacion(
    sector_slug: str, slug: str, payload: dict, session: Session = Depends(get_session)
):
    _sector_por_slug(session, sector_slug)
    ubicacion = session.scalar(
        select(Ubicacion).where(
            Ubicacion.sector_slug == sector_slug, Ubicacion.slug == slug
        )
    )
    if ubicacion is None:
        raise HTTPException(status_code=404, detail="ubicación no encontrada")
    if "slug" in payload and payload["slug"] != slug:
        raise HTTPException(
            status_code=422,
            detail="el slug no se puede cambiar (es el valor almacenado de las reservas)",
        )
    if "nombre" in payload:
        nombre = _campo_nombre_saneado(payload["nombre"], "ubicación")
        # Misma regla dentro del sector: dos filas visibles con el mismo
        # nombre no se pueden distinguir en el select.
        repetida = session.scalar(
            select(Ubicacion).where(
                Ubicacion.sector_slug == sector_slug,
                Ubicacion.nombre == nombre,
                Ubicacion.slug != slug,
            )
        )
        if repetida is not None:
            raise HTTPException(
                status_code=409,
                detail=(
                    f"ya existe una ubicación llamada {nombre!r} en el sector "
                    f"{sector_slug!r}"
                ),
            )
        ubicacion.nombre = nombre
    if "orden" in payload:
        ubicacion.orden = int(payload["orden"] or 0)
    session.commit()
    session.refresh(ubicacion)
    return {
        "id": ubicacion.id,
        "sector_slug": ubicacion.sector_slug,
        "nombre": ubicacion.nombre,
        "slug": ubicacion.slug,
        "orden": ubicacion.orden,
    }


@router.delete(
    "/{sector_slug}/ubicaciones/{slug}",
    summary="Eliminar una ubicación (sin reservas que la usen)",
)
def eliminar_ubicacion(
    sector_slug: str, slug: str, session: Session = Depends(get_session)
):
    _sector_por_slug(session, sector_slug)
    ubicacion = session.scalar(
        select(Ubicacion).where(
            Ubicacion.sector_slug == sector_slug, Ubicacion.slug == slug
        )
    )
    if ubicacion is None:
        raise HTTPException(status_code=404, detail="ubicación no encontrada")
    en_uso = _reservas_con_ubicacion(session, sector_slug, slug)
    if en_uso:
        raise HTTPException(
            status_code=409,
            detail=(
                f"la ubicación la usan {en_uso} reserva(s): "
                "reasignalas antes de eliminarla"
            ),
        )
    session.delete(ubicacion)
    session.commit()
    return {"eliminado": slug}
