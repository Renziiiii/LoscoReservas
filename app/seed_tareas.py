"""Semilla inicial de LoscoTask: transcripción del prototipo OpenPencil.

Mismas 5 áreas, 42 tareas, responsables, colores y orden que
`web/src/lib/loscotask/demo.ts`. Idempotente: sólo siembra cuando
`tareas_area` está vacía (patrón de `asegurar_estados`/`obtener_configuracion`),
así una base ya configurada por el cliente nunca se pisa.
"""

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Tarea, TareaArea

# (nombre, color, [(nombre de tarea, resp), ...]) en orden del prototipo.
AREAS_PROTOTIPO: tuple[tuple[str, str, tuple[tuple[str, str | None], ...]], ...] = (
    (
        "Caja",
        "#e54666",
        (
            ("Abrir caja y anotar el cambio", "Cuqui"),
            ("Verificar fondo inicial con el encargado de salón", "Cuqui"),
            ("Encender sistema, probar POS y conexión", "Cuqui"),
            ("Verificar que los precios del sistema coincidan con la carta", "Cuqui"),
            ("Confirmar que no queden comandas abiertas del turno anterior", "Cuqui"),
        ),
    ),
    (
        "Salón PB",
        "#0eb39e",
        (
            ("Confirmar reservas", "Cuqui"),
            ("Barrer y baldear piso salón", "Cuqui"),
            ("Limpiar mesas, sillas y sillones", "Cuqui"),
            ("Limpiar baño PB", None),
            ("Reponer papel higiénico PB", None),
            ("Reponer jabón y cestos en baño PB", None),
            ("Barrer y baldear patio PB", None),
            ("Barrer vereda del frente", None),
            ("Fajinar cubiertos, saleros y QR", None),
            ("Doblar servilletas", None),
            ("Armar servilleteros y reponer servilletas en mesas", None),
            ("Limpiar vidrios y ventanas", None),
            ("Lustrar superficies empolvadas", None),
            ("Armar mesas de reservas PB", None),
            ("Revisar estabilidad de mesas y sillas; anotar las dañadas", None),
            ("Controlar depósito PB y circulación despejada", None),
        ),
    ),
    (
        "Salón PA",
        "#7eb6ff",
        (
            ("Limpiar mesas y sillas PA", None),
            ("Barrer y baldear terraza y salón PA", None),
            ("Limpiar baños PA (lavar el trapo)", None),
            ("Reponer papel higiénico PA", None),
            ("Reponer jabón y cestos en baño PA", None),
            ("Armar mesas de reservas PA", None),
        ),
    ),
    (
        "Ambiente",
        "#ffd60a",
        (
            ("Encender televisores", "Cuqui"),
            ("Bajar luces", "Cuqui"),
            (
                "Encender aire acondicionado y vaciar su depósito de agua "
                "(repetir cada hora)",
                "Cuqui",
            ),
            ("Revisar iluminación y música", "Cuqui"),
            ("Handies: verificar carga y funcionamiento", None),
            ("Revisar bandejas limpias", None),
        ),
    ),
    (
        "Barra",
        "#2781f6",
        (
            ("Revisar observaciones del turno anterior y limpieza de barra", None),
            (
                "Control de stock de bebidas críticas: agua, gaseosas, cerveza "
                "lata y tirada, destilados",
                None,
            ),
            (
                "Cerveza tirada: nivel de barril, barril de reemplazo, grifos, "
                "pérdidas y espuma",
                None,
            ),
            ("Hielo: verificar reserva y limpieza del almacenamiento", None),
            ("Mise en place: frutas, menta, jugos, almíbar", None),
            ("Cristalería: cantidad, limpieza, retirar piezas rotas", None),
            ("Heladeras y freezers: puertas, temperatura, vencimientos", None),
            ("Botellas abiertas correctamente cerradas y rotuladas", None),
            (
                "Utensilios en su lugar: jiggers, cocteleras, coladores, "
                "pinzas, tablas",
                None,
            ),
        ),
    ),
)


def asegurar_tareas(engine) -> None:
    """Siembra idempotente de áreas y tareas del prototipo: sólo si
    `tareas_area` está vacía. Se llama desde el lifespan de create_app."""
    with Session(engine) as session:
        total = session.scalar(select(func.count()).select_from(TareaArea))
        if total:
            return
        for orden_area, (nombre, color, tareas) in enumerate(AREAS_PROTOTIPO):
            area = TareaArea(
                nombre=nombre,
                color=color,
                orden=orden_area,
                created_by="sistema",
            )
            session.add(area)
            session.flush()
            for orden_tarea, (nombre_tarea, resp) in enumerate(tareas):
                session.add(
                    Tarea(
                        area_id=area.id,
                        nombre=nombre_tarea,
                        resp=resp,
                        orden=orden_tarea,
                        created_by="sistema",
                    )
                )
        session.commit()
