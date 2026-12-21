"""LoscoTask backend (T4, S10-corregida/S12/S13/S14).

Areas, tareas and personas are admin-managed (S13); every authenticated user
can read everything (S10-corregida). Checks for a (tarea, fecha) are toggled
by any authenticated user, and every write appends one row to
`tareas_evento` (S14) — the API never updates or deletes that log. Deletes
are guarded so areas with tareas and tareas with completion events return
409, protecting the stats history.
"""

import re
from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth import get_current_user, require_admin
from app.db import get_session
from app.models import (
    Tarea,
    TareaArea,
    TareaCheck,
    TareaEvento,
    TareaPersona,
)

router = APIRouter(prefix="/api/tareas", tags=["tareas"])

_FECHA_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

_RRULE_FREQ_VALIDOS = {"DAILY", "WEEKLY", "MONTHLY", "YEARLY"}
_RRULE_BYDAY_VALIDOS = {"MO", "TU", "WE", "TH", "FR", "SA", "SU"}
_RRULE_CLAVES = {
    "FREQ",
    "INTERVAL",
    "BYDAY",
    "BYMONTHDAY",
    "UNTIL",
    "DTSTART",
    "COUNT",
}


class AreaCreate(BaseModel):
    nombre: str | None = None
    color: str | None = None
    orden: int | None = None


def _nombre_valido(value: object, entidad: str) -> str:
    nombre = value.strip() if isinstance(value, str) else ""
    if not nombre or len(nombre) > 120:
        raise HTTPException(
            status_code=422,
            detail=f"el nombre del {entidad} es obligatorio (máx 120 caracteres)",
        )
    return nombre


def _color_valido(value: object) -> str | None:
    if value is None:
        return None
    texto = str(value).strip().lower()
    if not texto:
        return None
    if not re.fullmatch(r"#[0-9a-f]{6}", texto):
        raise HTTPException(
            status_code=422, detail="color inválido: usá el formato #rrggbb"
        )
    return texto


def _fecha_valida(value: str) -> date:
    if not isinstance(value, str) or not _FECHA_RE.fullmatch(value):
        raise HTTPException(
            status_code=422, detail="fecha inválida: usá el formato YYYY-MM-DD"
        )
    try:
        return date.fromisoformat(value)
    except ValueError:
        raise HTTPException(
            status_code=422, detail="fecha inválida: usá el formato YYYY-MM-DD"
        ) from None


def _rrule_error(detail: str):
    raise HTTPException(status_code=422, detail=f"rrule inválido: {detail}")


def _rrule_entero_positivo(valor: str, clave: str) -> None:
    if not re.fullmatch(r"\d+", valor) or int(valor) <= 0:
        _rrule_error(f"{clave} debe ser un entero positivo")


def _rrule_valido(value: object) -> str | None:
    """Validate an RFC 5545 RRULE content string (S25/S27, L12).

    NULL or an empty string means FREQ=DAILY (the historical behavior).
    Keys are normalized to upper-case and joined with `;`; FREQ values are
    validated and the raw parameter values are stored without recomputation.
    """
    if value is None:
        return None
    if not isinstance(value, str):
        _rrule_error("debe ser texto o null")
    texto = value.strip()
    if not texto:
        return None
    vistos: set[str] = set()
    salida: list[str] = []
    freq: str | None = None
    for parte in texto.split(";"):
        parte = parte.strip()
        if not parte:
            _rrule_error("parámetro vacío")
        if "=" not in parte:
            _rrule_error(f"parámetro sin '=': {parte!r}")
        clave, valor = parte.split("=", 1)
        clave = clave.strip().upper()
        valor = valor.strip()
        if not clave or not valor:
            _rrule_error(f"parámetro inválido: {parte!r}")
        if clave not in _RRULE_CLAVES:
            _rrule_error(f"clave desconocida: {clave}")
        if clave in vistos:
            _rrule_error(f"clave duplicada: {clave}")
        vistos.add(clave)
        if clave == "FREQ":
            valor = valor.upper()
            if valor not in _RRULE_FREQ_VALIDOS:
                _rrule_error(f"FREQ inválido: {valor}")
            freq = valor
        elif clave in ("INTERVAL", "COUNT"):
            _rrule_entero_positivo(valor, clave)
        elif clave == "BYDAY":
            dias = valor.upper().split(",")
            if any(dia not in _RRULE_BYDAY_VALIDOS for dia in dias):
                _rrule_error(f"BYDAY inválido: {valor}")
            valor = ",".join(dias)
        elif clave == "BYMONTHDAY":
            dias_mes = valor.split(",")
            for dia_mes in dias_mes:
                if not re.fullmatch(r"-?\d+", dia_mes):
                    _rrule_error(f"BYMONTHDAY inválido: {valor}")
                numero = int(dia_mes)
                if numero == 0 or numero > 31 or numero < -31:
                    _rrule_error(f"BYMONTHDAY inválido: {valor}")
        elif clave == "UNTIL":
            try:
                if re.fullmatch(r"\d{8}", valor):
                    date(int(valor[0:4]), int(valor[4:6]), int(valor[6:8]))
                elif _FECHA_RE.fullmatch(valor):
                    date.fromisoformat(valor)
                else:
                    raise ValueError
            except ValueError:
                _rrule_error(f"UNTIL inválido: {valor}")
        elif clave == "DTSTART":
            try:
                if not _FECHA_RE.fullmatch(valor):
                    raise ValueError
                date.fromisoformat(valor)
            except ValueError:
                _rrule_error(f"DTSTART inválido: {valor}")
        salida.append(f"{clave}={valor}")
    if freq is None:
        _rrule_error("falta FREQ")
    return ";".join(salida)


def _commit_o_409(session: Session, detail: str) -> None:
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        raise HTTPException(status_code=409, detail=detail) from None


def _area_por_id(session: Session, area_id: int) -> TareaArea:
    area = session.get(TareaArea, area_id)
    if area is None:
        raise HTTPException(status_code=404, detail="área no encontrada")
    return area


def _tarea_por_id(session: Session, tarea_id: int) -> Tarea:
    tarea = session.get(Tarea, tarea_id)
    if tarea is None:
        raise HTTPException(status_code=404, detail="tarea no encontrada")
    return tarea


def _ids_con_eventos(session: Session) -> set[int]:
    """IDs de tareas con al menos un evento de cumplimiento (S30): la misma
    regla que el guard del DELETE, expuesta para que el SPA oculte el botón
    de eliminar cuando la tarea no puede borrarse."""
    return set(session.scalars(select(TareaEvento.tarea_id).distinct()).all())


def _tarea_eliminable(session: Session, tarea: Tarea) -> bool:
    return not session.scalar(
        select(func.count()).select_from(TareaEvento).where(
            TareaEvento.tarea_id == tarea.id
        )
    )


def _fila_area(
    area: TareaArea, tareas: list[Tarea], ids_con_eventos: set[int]
) -> dict:
    return {
        "id": area.id,
        "nombre": area.nombre,
        "color": area.color,
        "orden": area.orden,
        "tareas": [
            {
                "id": t.id,
                "area_id": t.area_id,
                "nombre": t.nombre,
                "resp": t.resp,
                "orden": t.orden,
                "rrule": t.rrule,
                "archivada": bool(t.archivada),
                "eliminable": t.id not in ids_con_eventos,
            }
            for t in tareas
        ],
    }


def _fila_tarea(tarea: Tarea, eliminable: bool) -> dict:
    return {
        "id": tarea.id,
        "area_id": tarea.area_id,
        "nombre": tarea.nombre,
        "resp": tarea.resp,
        "orden": tarea.orden,
        "rrule": tarea.rrule,
        "archivada": bool(tarea.archivada),
        "eliminable": eliminable,
    }


def _fila_persona(persona: TareaPersona) -> dict:
    return {"id": persona.id, "nombre": persona.nombre}


def _fila_check(check: TareaCheck) -> dict:
    return {
        "tarea_id": check.tarea_id,
        "fecha": check.fecha.isoformat(),
        "hecho": check.hecho,
        "actualizado_por": check.actualizado_por,
    }


# --- Areas ---


@router.get("/areas", summary="Áreas con sus tareas (ordenadas por orden e id)")
def listar_areas(session: Session = Depends(get_session)):
    areas = session.scalars(
        select(TareaArea).order_by(TareaArea.orden, TareaArea.id)
    ).all()
    tareas = session.scalars(select(Tarea).order_by(Tarea.orden, Tarea.id)).all()
    con_eventos = _ids_con_eventos(session)
    por_area: dict[int, list[Tarea]] = {}
    for tarea in tareas:
        por_area.setdefault(tarea.area_id, []).append(tarea)
    return [_fila_area(a, por_area.get(a.id, []), con_eventos) for a in areas]


@router.post("/areas", status_code=201, summary="Crear un área (admin)")
def crear_area(
    payload: AreaCreate,
    session: Session = Depends(get_session),
    username: str = Depends(require_admin),
):
    nombre = _nombre_valido(payload.nombre, "área")
    color = _color_valido(payload.color)
    if session.scalar(select(TareaArea).where(TareaArea.nombre == nombre)):
        raise HTTPException(status_code=409, detail=f"ya existe el área {nombre!r}")
    area = TareaArea(
        nombre=nombre,
        color=color,
        orden=payload.orden or 0,
        created_by=username,
    )
    session.add(area)
    _commit_o_409(session, f"ya existe el área {nombre!r}")
    session.refresh(area)
    return _fila_area(area, [], set())


@router.patch("/areas/{area_id}", summary="Editar un área (admin)")
def editar_area(
    area_id: int,
    payload: dict,
    session: Session = Depends(get_session),
    username: str = Depends(require_admin),
):
    area = _area_por_id(session, area_id)
    if "nombre" in payload:
        nombre = _nombre_valido(payload["nombre"], "área")
        repetida = session.scalar(
            select(TareaArea).where(
                TareaArea.nombre == nombre, TareaArea.id != area.id
            )
        )
        if repetida is not None:
            raise HTTPException(
                status_code=409, detail=f"ya existe el área {nombre!r}"
            )
        area.nombre = nombre
    if "color" in payload:
        area.color = _color_valido(payload["color"])
    if "orden" in payload:
        area.orden = int(payload["orden"] or 0)
    _commit_o_409(session, "ya existe un área con ese nombre")
    session.refresh(area)
    tareas = session.scalars(
        select(Tarea).where(Tarea.area_id == area.id).order_by(Tarea.orden, Tarea.id)
    ).all()
    return _fila_area(area, list(tareas), _ids_con_eventos(session))


@router.delete("/areas/{area_id}", summary="Eliminar un área vacía (admin)")
def eliminar_area(
    area_id: int,
    session: Session = Depends(get_session),
    username: str = Depends(require_admin),
):
    area = _area_por_id(session, area_id)
    en_uso = session.scalar(
        select(func.count()).select_from(Tarea).where(Tarea.area_id == area.id)
    )
    if en_uso:
        raise HTTPException(
            status_code=409,
            detail=(
                f"el área tiene {en_uso} tarea(s): movelas o eliminalas antes "
                "de borrar el área"
            ),
        )
    session.delete(area)
    session.commit()
    return {"eliminado": area_id}


# --- Tareas ---


@router.post("/tareas", status_code=201, summary="Crear una tarea en un área (admin)")
def crear_tarea(
    payload: dict,
    session: Session = Depends(get_session),
    username: str = Depends(require_admin),
):
    area_id = payload.get("area_id")
    try:
        area_id = int(area_id)
    except (TypeError, ValueError):
        raise HTTPException(status_code=422, detail="area_id es obligatorio") from None
    if session.get(TareaArea, area_id) is None:
        raise HTTPException(status_code=404, detail="área no encontrada")
    nombre = _nombre_valido(payload.get("nombre"), "tarea")
    resp = payload.get("resp")
    if resp is not None:
        resp = str(resp).strip() or None
    rrule = _rrule_valido(payload.get("rrule"))
    tarea = Tarea(
        area_id=area_id,
        nombre=nombre,
        resp=resp,
        orden=int(payload.get("orden") or 0),
        rrule=rrule,
        created_by=username,
    )
    session.add(tarea)
    session.commit()
    session.refresh(tarea)
    return _fila_tarea(tarea, _tarea_eliminable(session, tarea))


@router.patch("/tareas/{tarea_id}", summary="Editar una tarea (admin)")
def editar_tarea(
    tarea_id: int,
    payload: dict,
    session: Session = Depends(get_session),
    username: str = Depends(require_admin),
):
    tarea = _tarea_por_id(session, tarea_id)
    if "nombre" in payload:
        tarea.nombre = _nombre_valido(payload["nombre"], "tarea")
    if "resp" in payload:
        resp = payload["resp"]
        tarea.resp = (str(resp).strip() or None) if resp is not None else None
    if "rrule" in payload:
        tarea.rrule = _rrule_valido(payload["rrule"])
    if "orden" in payload:
        tarea.orden = int(payload["orden"] or 0)
    if "area_id" in payload:
        try:
            nuevo_area_id = int(payload["area_id"])
        except (TypeError, ValueError):
            raise HTTPException(status_code=422, detail="area_id inválido") from None
        if session.get(TareaArea, nuevo_area_id) is None:
            raise HTTPException(status_code=404, detail="área no encontrada")
        tarea.area_id = nuevo_area_id
    if "archivada" in payload:
        archivada = payload["archivada"]
        if not isinstance(archivada, bool):
            raise HTTPException(status_code=422, detail="archivada debe ser booleano")
        tarea.archivada = archivada
    session.commit()
    session.refresh(tarea)
    return _fila_tarea(tarea, _tarea_eliminable(session, tarea))


@router.delete("/tareas/{tarea_id}", summary="Eliminar una tarea sin eventos (admin)")
def eliminar_tarea(
    tarea_id: int,
    session: Session = Depends(get_session),
    username: str = Depends(require_admin),
):
    tarea = _tarea_por_id(session, tarea_id)
    eventos = session.scalar(
        select(func.count()).select_from(TareaEvento).where(
            TareaEvento.tarea_id == tarea.id
        )
    )
    if eventos:
        raise HTTPException(
            status_code=409,
            detail=(
                f"la tarea tiene {eventos} evento(s) de cumplimiento: no se "
                "puede eliminar para no perder el historial"
            ),
        )
    checks = session.scalars(
        select(TareaCheck).where(TareaCheck.tarea_id == tarea.id)
    ).all()
    for check in checks:
        session.delete(check)
    session.delete(tarea)
    session.commit()
    return {"eliminado": tarea_id}


# --- Checks (cualquier usuario autenticado, S10-corregida) ---


@router.put("/checks/{tarea_id}/{fecha}", summary="Marcar/desmarcar una tarea en una fecha")
def marcar_check(
    tarea_id: int,
    fecha: str,
    payload: dict,
    session: Session = Depends(get_session),
    username: str = Depends(get_current_user),
):
    fecha_dia = _fecha_valida(fecha)
    hecho = payload.get("hecho")
    if not isinstance(hecho, bool):
        raise HTTPException(status_code=422, detail="hecho debe ser booleano")
    tarea = _tarea_por_id(session, tarea_id)
    # S30: una tarea archivada quedó fuera de uso; no acepta nuevos checks
    # (ni eventos) para no mezclar su historial con actividad posterior.
    if tarea.archivada:
        raise HTTPException(
            status_code=409,
            detail="la tarea está archivada: no se pueden registrar checks",
        )

    check = session.scalar(
        select(TareaCheck).where(
            TareaCheck.tarea_id == tarea.id, TareaCheck.fecha == fecha_dia
        )
    )
    if check is None:
        check = TareaCheck(
            tarea_id=tarea.id,
            fecha=fecha_dia,
            hecho=hecho,
            actualizado_por=username,
        )
        session.add(check)
    else:
        check.hecho = hecho
        check.actualizado_por = username
    session.add(
        TareaEvento(
            tarea_id=tarea.id,
            fecha=fecha_dia,
            usuario=username,
            hecho=hecho,
        )
    )
    session.commit()
    session.refresh(check)
    return _fila_check(check)


@router.get("/checks", summary="Checks en un rango inclusivo de fechas")
def listar_checks(
    desde: str,
    hasta: str,
    session: Session = Depends(get_session),
):
    desde_dia = _fecha_valida(desde)
    hasta_dia = _fecha_valida(hasta)
    checks = session.scalars(
        select(TareaCheck)
        .where(TareaCheck.fecha >= desde_dia, TareaCheck.fecha <= hasta_dia)
        .order_by(TareaCheck.tarea_id, TareaCheck.fecha)
    ).all()
    return [_fila_check(check) for check in checks]


# --- Personas (S12 datos) ---


@router.get("/personas", summary="Personas configuradas")
def listar_personas(session: Session = Depends(get_session)):
    personas = session.scalars(
        select(TareaPersona).order_by(TareaPersona.id)
    ).all()
    return [_fila_persona(p) for p in personas]


@router.post("/personas", status_code=201, summary="Crear una persona (admin)")
def crear_persona(
    payload: dict,
    session: Session = Depends(get_session),
    username: str = Depends(require_admin),
):
    nombre = _nombre_valido(payload.get("nombre"), "persona")
    if session.scalar(select(TareaPersona).where(TareaPersona.nombre == nombre)):
        raise HTTPException(status_code=409, detail=f"ya existe la persona {nombre!r}")
    persona = TareaPersona(nombre=nombre)
    session.add(persona)
    _commit_o_409(session, f"ya existe la persona {nombre!r}")
    session.refresh(persona)
    return _fila_persona(persona)


@router.patch("/personas/{persona_id}", summary="Renombrar una persona (admin)")
def editar_persona(
    persona_id: int,
    payload: dict,
    session: Session = Depends(get_session),
    username: str = Depends(require_admin),
):
    persona = session.get(TareaPersona, persona_id)
    if persona is None:
        raise HTTPException(status_code=404, detail="persona no encontrada")
    if "nombre" in payload:
        nombre = _nombre_valido(payload["nombre"], "persona")
        repetida = session.scalar(
            select(TareaPersona).where(
                TareaPersona.nombre == nombre, TareaPersona.id != persona.id
            )
        )
        if repetida is not None:
            raise HTTPException(
                status_code=409, detail=f"ya existe la persona {nombre!r}"
            )
        persona.nombre = nombre
    _commit_o_409(session, "ya existe una persona con ese nombre")
    session.refresh(persona)
    return _fila_persona(persona)


@router.delete("/personas/{persona_id}", summary="Eliminar una persona (admin)")
def eliminar_persona(
    persona_id: int,
    session: Session = Depends(get_session),
    username: str = Depends(require_admin),
):
    persona = session.get(TareaPersona, persona_id)
    if persona is None:
        raise HTTPException(status_code=404, detail="persona no encontrada")
    session.delete(persona)
    session.commit()
    return {"eliminado": persona_id}
