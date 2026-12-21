"""T4 (S10-corregida, S12-datos, S13, S14) — backend de LoscoTask.

Cubre: permisos admin (escritura areas/tareas/personas) vs cualquier usuario
autenticado (lectura y checks), CRUD y orden, guards de borrado (409 con
tareas / con eventos), upsert de checks por fecha con log append-only en
`tareas_evento`, unicidad 409, area desconocida 404, fecha inválida 422 y
creacion de las tablas nuevas por el arranque normal de la app.
"""

import sqlite3

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.config import Settings
from app.db import Base, make_engine
from app.main import create_app
from app.models import Tarea, TareaArea

TEST_USERS = "admin:adminpass,valen:testpass123"
TEST_ADMINS = "admin"


def _make_settings(tmp_path) -> Settings:
    return Settings(
        database_path=tmp_path / "reservas.db",
        users=TEST_USERS,
        admins=TEST_ADMINS,
        jwt_secret="test-secret-0123456789abcdef0123456789abcdef",
        _env_file=None,
    )


@pytest.fixture()
def env(tmp_path):
    """App con catálogo vacío + TestClient compartido y ruta de la DB.

    El arranque limpio siembra el prototipo (5 áreas / 42 tareas); los tests
    de CRUD/permisos parten del catálogo vacío para no depender de la semilla.
    """
    app = create_app(_make_settings(tmp_path))
    db = tmp_path / "reservas.db"
    with TestClient(app) as test_client:
        con = sqlite3.connect(db)
        con.execute("DELETE FROM tareas_tarea")
        con.execute("DELETE FROM tareas_area")
        con.commit()
        con.close()
        yield {
            "client": test_client,
            "app": app,
            "db": db,
        }


def _login(env, username: str, password: str):
    client = env["client"]
    client.headers.pop("Authorization", None)
    response = client.post(
        "/api/auth/login",
        data={"username": username, "password": password},
    )
    assert response.status_code == 200, response.text
    client.headers["Authorization"] = f"Bearer {response.json()['access_token']}"
    return client


def _admin(env):
    return _login(env, "admin", "adminpass")


def _valen(env):
    return _login(env, "valen", "testpass123")


def _crear_area(client, nombre="Caja", **extra):
    response = client.post("/api/tareas/areas", json={"nombre": nombre, **extra})
    assert response.status_code == 201, response.text
    return response.json()


def _crear_tarea(client, area_id, nombre="Fondear caja", **extra):
    response = client.post(
        "/api/tareas/tareas", json={"area_id": area_id, "nombre": nombre, **extra}
    )
    assert response.status_code == 201, response.text
    return response.json()


# --- 1/2. Auth y permisos ---


def test_endpoints_requieren_autenticacion(env):
    client = env["client"]
    assert client.get("/api/tareas/areas").status_code == 401
    assert client.post("/api/tareas/areas", json={"nombre": "X"}).status_code == 401
    assert client.patch("/api/tareas/areas/1", json={"nombre": "X"}).status_code == 401
    assert client.delete("/api/tareas/areas/1").status_code == 401
    assert client.post("/api/tareas/tareas", json={"area_id": 1, "nombre": "X"}).status_code == 401
    assert client.patch("/api/tareas/tareas/1", json={"nombre": "X"}).status_code == 401
    assert client.delete("/api/tareas/tareas/1").status_code == 401
    assert client.put("/api/tareas/checks/1/2026-01-05", json={"hecho": True}).status_code == 401
    assert client.get("/api/tareas/checks?desde=2026-01-01&hasta=2026-01-07").status_code == 401
    assert client.get("/api/tareas/personas").status_code == 401
    assert client.post("/api/tareas/personas", json={"nombre": "X"}).status_code == 401
    assert client.patch("/api/tareas/personas/1", json={"nombre": "X"}).status_code == 401
    assert client.delete("/api/tareas/personas/1").status_code == 401


def test_no_admin_403_en_escrituras_y_lecturas_permitidas(env):
    _admin(env)
    area = _crear_area(env["client"])
    tarea = _crear_tarea(env["client"], area["id"])
    persona = env["client"].post("/api/tareas/personas", json={"nombre": "Cuqui"}).json()

    client = _valen(env)
    # Lectura permitida para usuario autenticado normal.
    assert client.get("/api/tareas/areas").status_code == 200
    assert client.get("/api/tareas/checks?desde=2026-01-01&hasta=2026-01-07").status_code == 200
    assert client.get("/api/tareas/personas").status_code == 200

    rechazos = [
        client.post("/api/tareas/areas", json={"nombre": "Barra"}),
        client.patch(f"/api/tareas/areas/{area['id']}", json={"nombre": "Barra"}),
        client.delete(f"/api/tareas/areas/{area['id']}"),
        client.post("/api/tareas/tareas", json={"area_id": area["id"], "nombre": "Otra"}),
        client.patch(f"/api/tareas/tareas/{tarea['id']}", json={"nombre": "Otra"}),
        client.delete(f"/api/tareas/tareas/{tarea['id']}"),
        client.post("/api/tareas/personas", json={"nombre": "Otra"}),
        client.patch(f"/api/tareas/personas/{persona['id']}", json={"nombre": "Otra"}),
        client.delete(f"/api/tareas/personas/{persona['id']}"),
    ]
    for response in rechazos:
        assert response.status_code == 403, response.text
        assert response.json()["detail"] == "not admin"

    # Nada de lo rechazado se guardó.
    areas = client.get("/api/tareas/areas").json()
    assert [a["nombre"] for a in areas] == ["Caja"]
    assert [t["nombre"] for t in areas[0]["tareas"]] == ["Fondear caja"]
    assert [p["nombre"] for p in client.get("/api/tareas/personas").json()] == ["Cuqui"]


# --- 3. CRUD y orden ---


def test_crud_areas_tareas_orden_y_rename(env):
    client = _admin(env)
    caja = _crear_area(client, "Caja", color="#e54666")
    salon = _crear_area(client, "Salon PB", color="#0eb39e")
    assert caja["color"] == "#e54666"
    assert caja["orden"] == 0

    tarea1 = _crear_tarea(client, caja["id"], "Fondear caja", resp="Cuqui")
    tarea2 = _crear_tarea(client, caja["id"], "Cerrar caja")
    assert tarea1["resp"] == "Cuqui"

    # Tareas ordenadas por orden y luego id (default 0 => por id).
    areas = client.get("/api/tareas/areas").json()
    assert [a["nombre"] for a in areas] == ["Caja", "Salon PB"]
    assert [t["nombre"] for t in areas[0]["tareas"]] == ["Fondear caja", "Cerrar caja"]
    assert areas[0]["tareas"][0]["resp"] == "Cuqui"

    # Reordenar tareas y áreas se refleja en GET.
    assert client.patch(
        f"/api/tareas/tareas/{tarea2['id']}", json={"orden": 1}
    ).status_code == 200
    assert client.patch(
        f"/api/tareas/tareas/{tarea1['id']}", json={"orden": 5}
    ).status_code == 200
    areas = client.get("/api/tareas/areas").json()
    assert [t["nombre"] for t in areas[0]["tareas"]] == ["Cerrar caja", "Fondear caja"]

    assert client.patch(
        f"/api/tareas/areas/{salon['id']}", json={"orden": 1}
    ).status_code == 200
    assert client.patch(
        f"/api/tareas/areas/{caja['id']}", json={"orden": 3}
    ).status_code == 200
    areas = client.get("/api/tareas/areas").json()
    assert [a["nombre"] for a in areas] == ["Salon PB", "Caja"]

    # Renombrar área y tarea, y mover tarea de área.
    renamed = client.patch(
        f"/api/tareas/areas/{caja['id']}", json={"nombre": "Caja Principal"}
    )
    assert renamed.status_code == 200
    assert renamed.json()["nombre"] == "Caja Principal"
    moved = client.patch(
        f"/api/tareas/tareas/{tarea1['id']}",
        json={"nombre": "Fondear", "resp": "Valen", "area_id": salon["id"]},
    )
    assert moved.status_code == 200
    body = moved.json()
    assert body["area_id"] == salon["id"]
    assert body["nombre"] == "Fondear"
    assert body["resp"] == "Valen"

    # Borrar un área vacía funciona.
    vacia = _crear_area(client, "Vacia")
    assert client.delete(f"/api/tareas/areas/{vacia['id']}").status_code == 200
    assert "Vacia" not in [a["nombre"] for a in client.get("/api/tareas/areas").json()]


def test_crear_area_orden_no_numerico_422_sin_crear(env):
    client = _admin(env)
    response = client.post(
        "/api/tareas/areas", json={"nombre": "Caja", "orden": "no-es-numero"}
    )
    assert response.status_code == 422, response.text
    assert client.get("/api/tareas/areas").json() == []


# --- 4. Guards de borrado (409/ok) ---


def test_delete_area_con_tareas_409_y_no_borra(env):
    client = _admin(env)
    area = _crear_area(client)
    _crear_tarea(client, area["id"])
    response = client.delete(f"/api/tareas/areas/{area['id']}")
    assert response.status_code == 409
    assert [a["nombre"] for a in client.get("/api/tareas/areas").json()] == ["Caja"]
    assert len(client.get("/api/tareas/areas").json()[0]["tareas"]) == 1


def test_delete_tarea_con_eventos_409_sin_eventos_ok(env):
    client = _admin(env)
    area = _crear_area(client)
    con_evento = _crear_tarea(client, area["id"], "Con check")
    sin_evento = _crear_tarea(client, area["id"], "Sin check")

    assert client.put(
        f"/api/tareas/checks/{con_evento['id']}/2026-01-05", json={"hecho": True}
    ).status_code == 200

    bloqueado = client.delete(f"/api/tareas/tareas/{con_evento['id']}")
    assert bloqueado.status_code == 409
    assert [t["id"] for t in client.get("/api/tareas/areas").json()[0]["tareas"]] == [
        con_evento["id"],
        sin_evento["id"],
    ]

    libre = client.delete(f"/api/tareas/tareas/{sin_evento['id']}")
    assert libre.status_code == 200
    assert [t["id"] for t in client.get("/api/tareas/areas").json()[0]["tareas"]] == [
        con_evento["id"]
    ]


# --- 5. Checks upsert + log append-only ---


def test_checks_toggle_estado_y_eventos_append_only(env):
    client = _admin(env)
    area = _crear_area(client)
    tarea = _crear_tarea(client, area["id"])

    client = _valen(env)
    primera = client.put(
        f"/api/tareas/checks/{tarea['id']}/2026-01-05", json={"hecho": True}
    )
    assert primera.status_code == 200, primera.text
    assert primera.json()["hecho"] is True
    assert primera.json()["actualizado_por"] == "valen"

    segunda = client.put(
        f"/api/tareas/checks/{tarea['id']}/2026-01-05", json={"hecho": False}
    )
    assert segunda.status_code == 200, segunda.text
    assert segunda.json()["hecho"] is False
    assert segunda.json()["actualizado_por"] == "valen"

    checks = client.get(
        "/api/tareas/checks?desde=2026-01-01&hasta=2026-01-07"
    )
    assert checks.status_code == 200, checks.text
    assert checks.json() == [
        {
            "tarea_id": tarea["id"],
            "fecha": "2026-01-05",
            "hecho": False,
            "actualizado_por": "valen",
        }
    ]

    con = sqlite3.connect(env["db"])
    filas = con.execute(
        "SELECT tarea_id, fecha, usuario, hecho FROM tareas_evento ORDER BY id"
    ).fetchall()
    con.close()
    assert filas == [
        (tarea["id"], "2026-01-05", "valen", 1),
        (tarea["id"], "2026-01-05", "valen", 0),
    ]

    # Un segundo usuario sobrescribe el estado y agrega su propio evento.
    client = _admin(env)
    tercera = client.put(
        f"/api/tareas/checks/{tarea['id']}/2026-01-05", json={"hecho": True}
    )
    assert tercera.status_code == 200
    assert tercera.json()["actualizado_por"] == "admin"
    checks = client.get("/api/tareas/checks?desde=2026-01-05&hasta=2026-01-05").json()
    assert len(checks) == 1
    assert checks[0]["hecho"] is True
    assert checks[0]["actualizado_por"] == "admin"

    con = sqlite3.connect(env["db"])
    filas = con.execute(
        "SELECT tarea_id, fecha, usuario, hecho FROM tareas_evento ORDER BY id"
    ).fetchall()
    con.close()
    assert filas == [
        (tarea["id"], "2026-01-05", "valen", 1),
        (tarea["id"], "2026-01-05", "valen", 0),
        (tarea["id"], "2026-01-05", "admin", 1),
    ]


# --- 6. Integridad y validaciones ---


def test_duplicados_409_area_y_persona(env):
    client = _admin(env)
    _crear_area(client, "Caja")
    dup_area = client.post("/api/tareas/areas", json={"nombre": "Caja"})
    assert dup_area.status_code == 409
    assert [a["nombre"] for a in client.get("/api/tareas/areas").json()] == ["Caja"]

    assert client.post("/api/tareas/personas", json={"nombre": "Cuqui"}).status_code == 201
    dup_persona = client.post("/api/tareas/personas", json={"nombre": "Cuqui"})
    assert dup_persona.status_code == 409
    assert [p["nombre"] for p in client.get("/api/tareas/personas").json()] == ["Cuqui"]

    # Renombrar a un nombre existente también da 409 y no cambia nada.
    otra = client.post("/api/tareas/personas", json={"nombre": "Valen"}).json()
    dup_rename = client.patch(
        f"/api/tareas/personas/{otra['id']}", json={"nombre": "Cuqui"}
    )
    assert dup_rename.status_code == 409
    assert [p["nombre"] for p in client.get("/api/tareas/personas").json()] == [
        "Cuqui",
        "Valen",
    ]


def test_tarea_area_desconocida_404(env):
    client = _admin(env)
    response = client.post(
        "/api/tareas/tareas", json={"area_id": 999, "nombre": "Huérfana"}
    )
    assert response.status_code == 404
    assert client.get("/api/tareas/areas").json() == []


def test_fecha_invalida_422_y_no_guarda(env):
    client = _admin(env)
    area = _crear_area(client)
    tarea = _crear_tarea(client, area["id"])

    for mala in ("2026-1-5", "05-01-2026", "2026-13-01", "ayer"):
        response = client.put(
            f"/api/tareas/checks/{tarea['id']}/{mala}", json={"hecho": True}
        )
        assert response.status_code == 422, (mala, response.text)

    rango = client.get("/api/tareas/checks?desde=2026-01-01&hasta=mal")
    assert rango.status_code == 422

    con = sqlite3.connect(env["db"])
    eventos = con.execute("SELECT COUNT(*) FROM tareas_evento").fetchone()[0]
    checks = con.execute("SELECT COUNT(*) FROM tareas_check").fetchone()[0]
    con.close()
    assert eventos == 0
    assert checks == 0


def test_check_tarea_inexistente_404(env):
    client = _admin(env)
    response = client.put("/api/tareas/checks/999/2026-01-05", json={"hecho": True})
    assert response.status_code == 404


# --- 7. Creacion de tablas por el arranque normal ---


def test_arranque_crea_tablas_tareas_sin_migracion_manual(env):
    client = _admin(env)
    # La app ya arrancó por el fixture; operar la API demuestra que las
    # tablas existen, y acá verificamos los nombres en sqlite_master.
    area = _crear_area(client)
    tarea = _crear_tarea(client, area["id"])
    assert client.put(
        f"/api/tareas/checks/{tarea['id']}/2026-01-05", json={"hecho": True}
    ).status_code == 200
    assert client.post("/api/tareas/personas", json={"nombre": "Cuqui"}).status_code == 201

    con = sqlite3.connect(env["db"])
    tablas = {
        row[0]
        for row in con.execute("SELECT name FROM sqlite_master WHERE type='table'")
    }
    con.close()
    assert {
        "tareas_area",
        "tareas_tarea",
        "tareas_check",
        "tareas_evento",
        "tareas_persona",
    } <= tablas


# --- 8. Semilla del prototipo (idempotente) ---


def test_arranque_limpio_siembra_5_areas_y_42_tareas(tmp_path):
    app = create_app(_make_settings(tmp_path))
    with TestClient(app) as client:
        response = client.post(
            "/api/auth/login",
            data={"username": "admin", "password": "adminpass"},
        )
        assert response.status_code == 200, response.text
        client.headers["Authorization"] = f"Bearer {response.json()['access_token']}"

        areas = client.get("/api/tareas/areas").json()
        assert [
            (a["nombre"], a["color"], a["orden"]) for a in areas
        ] == [
            ("Caja", "#e54666", 0),
            ("Salón PB", "#0eb39e", 1),
            ("Salón PA", "#7eb6ff", 2),
            ("Ambiente", "#ffd60a", 3),
            ("Barra", "#2781f6", 4),
        ]
        assert [len(a["tareas"]) for a in areas] == [5, 16, 6, 6, 9]
        assert sum(len(a["tareas"]) for a in areas) == 42

        caja = areas[0]["tareas"]
        assert [t["nombre"] for t in caja[:2]] == [
            "Abrir caja y anotar el cambio",
            "Verificar fondo inicial con el encargado de salón",
        ]
        assert all(t["resp"] == "Cuqui" for t in caja)
        spb = areas[1]["tareas"]
        assert [t["resp"] for t in spb[:4]] == ["Cuqui", "Cuqui", "Cuqui", None]
        ambiente = areas[3]["tareas"]
        assert [t["resp"] for t in ambiente[:5]] == [
            "Cuqui",
            "Cuqui",
            "Cuqui",
            "Cuqui",
            None,
        ]
        assert areas[4]["tareas"][-1]["nombre"] == (
            "Utensilios en su lugar: jiggers, cocteleras, coladores, pinzas, tablas"
        )


def test_arranque_con_areas_existentes_no_re_siembra(tmp_path):
    settings = _make_settings(tmp_path)
    engine = make_engine(settings.database_path)
    Base.metadata.create_all(engine)
    with Session(engine) as session:
        area = TareaArea(
            nombre="Previa", color="#123456", orden=7, created_by="admin"
        )
        session.add(area)
        session.flush()
        session.add(
            Tarea(
                area_id=area.id,
                nombre="Tarea previa",
                resp="Ana",
                orden=3,
                created_by="admin",
            )
        )
        session.commit()
    engine.dispose()

    app = create_app(settings)
    with TestClient(app) as client:
        response = client.post(
            "/api/auth/login",
            data={"username": "admin", "password": "adminpass"},
        )
        assert response.status_code == 200, response.text
        client.headers["Authorization"] = f"Bearer {response.json()['access_token']}"

        areas = client.get("/api/tareas/areas").json()
        assert len(areas) == 1
        assert areas[0]["nombre"] == "Previa"
        assert [t["nombre"] for t in areas[0]["tareas"]] == ["Tarea previa"]
        assert areas[0]["tareas"][0]["resp"] == "Ana"


# --- 9. Recurrencia (S25/S27, L12): rrule ---


def test_crear_tarea_con_rrule_normaliza_y_persiste(env):
    client = _admin(env)
    area = _crear_area(client)
    tarea = _crear_tarea(
        client,
        area["id"],
        rrule="freq=weekly;interval=2;byday=we",
    )
    assert tarea["rrule"] == "FREQ=WEEKLY;INTERVAL=2;BYDAY=WE"

    areas = client.get("/api/tareas/areas").json()
    assert areas[0]["tareas"][0]["rrule"] == "FREQ=WEEKLY;INTERVAL=2;BYDAY=WE"


def test_patch_rrule_actualiza_y_limpia_a_null(env):
    client = _admin(env)
    area = _crear_area(client)
    tarea = _crear_tarea(client, area["id"])
    assert tarea["rrule"] is None

    patch = client.patch(
        f"/api/tareas/tareas/{tarea['id']}",
        json={"rrule": "FREQ=MONTHLY;BYMONTHDAY=1,-1"},
    )
    assert patch.status_code == 200, patch.text
    assert patch.json()["rrule"] == "FREQ=MONTHLY;BYMONTHDAY=1,-1"
    assert client.get("/api/tareas/areas").json()[0]["tareas"][0]["rrule"] == (
        "FREQ=MONTHLY;BYMONTHDAY=1,-1"
    )

    cleared_null = client.patch(
        f"/api/tareas/tareas/{tarea['id']}", json={"rrule": None}
    )
    assert cleared_null.status_code == 200, cleared_null.text
    assert cleared_null.json()["rrule"] is None
    assert client.get("/api/tareas/areas").json()[0]["tareas"][0]["rrule"] is None

    client.patch(
        f"/api/tareas/tareas/{tarea['id']}",
        json={"rrule": "FREQ=YEARLY;COUNT=3;UNTIL=2026-12-31;DTSTART=2026-01-01"},
    )
    cleared_empty = client.patch(
        f"/api/tareas/tareas/{tarea['id']}", json={"rrule": ""}
    )
    assert cleared_empty.status_code == 200, cleared_empty.text
    assert cleared_empty.json()["rrule"] is None
    assert client.get("/api/tareas/areas").json()[0]["tareas"][0]["rrule"] is None


def test_crear_tarea_sin_rrule_es_null(env):
    client = _admin(env)
    area = _crear_area(client)
    tarea = _crear_tarea(client, area["id"])
    assert tarea["rrule"] is None
    assert client.get("/api/tareas/areas").json()[0]["tareas"][0]["rrule"] is None


@pytest.mark.parametrize(
    "rrule",
    [
        "INTERVAL=2",  # falta FREQ
        "FREQ=HOURLY",
        "FREQ=DAILY;FREQ=WEEKLY",  # clave duplicada
        "FREQ=DAILY;BOGUS=1",  # clave desconocida
        "FREQ=DAILY;INTERVAL=0",
        "FREQ=DAILY;INTERVAL=-1",
        "FREQ=DAILY;INTERVAL=nan",
        "FREQ=DAILY;COUNT=0",
        "FREQ=WEEKLY;BYDAY=XX",
        "FREQ=WEEKLY;BYDAY=MO,FUNDAY",
        "FREQ=MONTHLY;BYMONTHDAY=0",
        "FREQ=MONTHLY;BYMONTHDAY=32",
        "FREQ=MONTHLY;BYMONTHDAY=abc",
        "FREQ=DAILY;UNTIL=basura",
        "FREQ=DAILY;UNTIL=2026-13-01",
        "FREQ=DAILY;DTSTART=basura",
        "FREQ=DAILY;DTSTART=2026-13-01",
    ],
)
def test_rrule_invalido_422_sin_guardar(env, rrule):
    client = _admin(env)
    area = _crear_area(client)
    response = client.post(
        "/api/tareas/tareas",
        json={"area_id": area["id"], "nombre": "Mala", "rrule": rrule},
    )
    assert response.status_code == 422, (rrule, response.text)
    assert "rrule" in response.json()["detail"].lower()
    assert client.get("/api/tareas/areas").json()[0]["tareas"] == []


def test_rrule_invalido_en_patch_422_y_no_cambia(env):
    client = _admin(env)
    area = _crear_area(client)
    tarea = _crear_tarea(client, area["id"], rrule="FREQ=DAILY")
    response = client.patch(
        f"/api/tareas/tareas/{tarea['id']}", json={"rrule": "FREQ=HOURLY"}
    )
    assert response.status_code == 422, response.text
    assert "rrule" in response.json()["detail"].lower()
    assert client.get("/api/tareas/areas").json()[0]["tareas"][0]["rrule"] == (
        "FREQ=DAILY"
    )


def test_migracion_rrule_en_base_previa(tmp_path):
    """L12/T6.1: una DB creada antes de la recurrencia recibe la columna
    `rrule` por la migración idempotente; NULL = diaria."""
    from sqlalchemy import create_engine, inspect, text

    from app.ajustes import _asegurar_columna_rrule

    engine = create_engine(f"sqlite:///{tmp_path / 'legada.db'}")
    with engine.begin() as conn:
        conn.execute(
            text(
                "CREATE TABLE tareas_tarea ("
                "id INTEGER PRIMARY KEY, area_id INTEGER NOT NULL, "
                "nombre VARCHAR(200) NOT NULL, resp VARCHAR(80), "
                "orden INTEGER NOT NULL DEFAULT 0, created_by VARCHAR(80), "
                "created_at DATETIME)"
            )
        )
    columnas_antes = [c["name"] for c in inspect(engine).get_columns("tareas_tarea")]
    assert "rrule" not in columnas_antes

    _asegurar_columna_rrule(engine)
    columnas = [c["name"] for c in inspect(engine).get_columns("tareas_tarea")]
    assert "rrule" in columnas

    # Segunda pasada: idempotente (no rompe, no duplica).
    _asegurar_columna_rrule(engine)
    columnas_re = [c["name"] for c in inspect(engine).get_columns("tareas_tarea")]
    assert columnas_re.count("rrule") == 1


# --- Archivo de tareas (S30): archivar en vez de borrar ---


def test_crear_tarea_devuelve_archivada_false(env):
    """Toda tarea nueva nace activa; el flag es visible en la API."""
    client = _admin(env)
    area = _crear_area(client)
    tarea = _crear_tarea(client, area["id"])
    assert tarea["archivada"] is False
    fila = client.get("/api/tareas/areas").json()[0]["tareas"][0]
    assert fila["archivada"] is False


def test_archivar_y_restaurar_tarea(env):
    """PATCH archivada=true archiva, false restaura; el listado lo refleja."""
    client = _admin(env)
    area = _crear_area(client)
    tarea = _crear_tarea(client, area["id"])

    response = client.patch(
        f"/api/tareas/tareas/{tarea['id']}", json={"archivada": True}
    )
    assert response.status_code == 200, response.text
    assert response.json()["archivada"] is True
    fila = client.get("/api/tareas/areas").json()[0]["tareas"][0]
    assert fila["archivada"] is True

    response = client.patch(
        f"/api/tareas/tareas/{tarea['id']}", json={"archivada": False}
    )
    assert response.status_code == 200, response.text
    assert response.json()["archivada"] is False


def test_archivada_rechaza_valor_no_booleano(env):
    client = _admin(env)
    area = _crear_area(client)
    tarea = _crear_tarea(client, area["id"])
    response = client.patch(
        f"/api/tareas/tareas/{tarea['id']}", json={"archivada": "si"}
    )
    assert response.status_code == 422, response.text
    fila = client.get("/api/tareas/areas").json()[0]["tareas"][0]
    assert fila["archivada"] is False


def test_marcar_check_tarea_archivada_rechazada(env):
    """Una tarea archivada no acepta nuevos checks ni genera eventos: quedó
    fuera de uso, su historial queda congelado."""
    import sqlite3

    client = _admin(env)
    area = _crear_area(client)
    tarea = _crear_tarea(client, area["id"])
    client.patch(f"/api/tareas/tareas/{tarea['id']}", json={"archivada": True})

    response = client.put(
        f"/api/tareas/checks/{tarea['id']}/2025-01-10", json={"hecho": True}
    )
    assert response.status_code == 409, response.text
    assert "archivada" in response.json()["detail"].lower()

    con = sqlite3.connect(env["db"])
    con.row_factory = sqlite3.Row
    eventos = con.execute(
        "SELECT COUNT(*) AS n FROM tareas_evento WHERE tarea_id = ?", (tarea["id"],)
    ).fetchone()["n"]
    checks = con.execute(
        "SELECT COUNT(*) AS n FROM tareas_check WHERE tarea_id = ?", (tarea["id"],)
    ).fetchone()["n"]
    con.close()
    assert eventos == 0
    assert checks == 0


def test_archivada_no_bloquea_otras_ediciones(env):
    """Archivar y editar otros campos son cambios independientes."""
    client = _admin(env)
    area = _crear_area(client)
    tarea = _crear_tarea(client, area["id"])
    response = client.patch(
        f"/api/tareas/tareas/{tarea['id']}", json={"archivada": True, "nombre": "Cierre"}
    )
    assert response.status_code == 200, response.text
    fila = response.json()
    assert fila["archivada"] is True
    assert fila["nombre"] == "Cierre"


def test_eliminar_tarea_archivada_sin_eventos_ok(env):
    """El archivo no cambia la regla de borrado: sin eventos se elimina."""
    client = _admin(env)
    area = _crear_area(client)
    tarea = _crear_tarea(client, area["id"])
    client.patch(f"/api/tareas/tareas/{tarea['id']}", json={"archivada": True})
    response = client.delete(f"/api/tareas/tareas/{tarea['id']}")
    assert response.status_code == 200, response.text
    assert client.get("/api/tareas/areas").json()[0]["tareas"] == []


def test_eliminable_sin_eventos_true(env):
    """Una tarea sin eventos es eliminable y la API lo reporta."""
    client = _admin(env)
    area = _crear_area(client)
    tarea = _crear_tarea(client, area["id"])
    assert tarea["eliminable"] is True
    fila = client.get("/api/tareas/areas").json()[0]["tareas"][0]
    assert fila["eliminable"] is True
    fila = client.patch(
        f"/api/tareas/tareas/{tarea['id']}", json={"orden": 1}
    ).json()
    assert fila["eliminable"] is True


def test_eliminable_con_eventos_false(env):
    """Un evento de cumplimiento vuelve la tarea ineliminable: es la señal
    que oculta el botón de basurero en el SPA (misma regla del DELETE)."""
    client = _admin(env)
    area = _crear_area(client)
    tarea_a = _crear_tarea(client, area["id"], nombre="Con historial")
    tarea_b = _crear_tarea(client, area["id"], nombre="Sin historial")

    response = client.put(
        f"/api/tareas/checks/{tarea_a['id']}/2025-01-10", json={"hecho": True}
    )
    assert response.status_code == 200, response.text

    filas = client.get("/api/tareas/areas").json()[0]["tareas"]
    por_nombre = {f["nombre"]: f for f in filas}
    assert por_nombre["Con historial"]["eliminable"] is False
    assert por_nombre["Sin historial"]["eliminable"] is True

    fila = client.patch(
        f"/api/tareas/tareas/{tarea_a['id']}", json={"nombre": "Renombrada"}
    ).json()
    assert fila["eliminable"] is False


def test_migracion_archivada_en_base_previa(tmp_path):
    """Una DB creada antes del archivo recibe la columna `archivada` por la
    migración idempotente; DEFAULT 0 mantiene las tareas activas."""
    from sqlalchemy import create_engine, inspect, text

    from app.ajustes import _asegurar_columna_archivada

    engine = create_engine(f"sqlite:///{tmp_path / 'legada.db'}")
    with engine.begin() as conn:
        conn.execute(
            text(
                "CREATE TABLE tareas_tarea ("
                "id INTEGER PRIMARY KEY, area_id INTEGER NOT NULL, "
                "nombre VARCHAR(200) NOT NULL, resp VARCHAR(80), "
                "orden INTEGER NOT NULL DEFAULT 0, created_by VARCHAR(80), "
                "created_at DATETIME)"
            )
        )
    columnas_antes = [c["name"] for c in inspect(engine).get_columns("tareas_tarea")]
    assert "archivada" not in columnas_antes

    _asegurar_columna_archivada(engine)
    columnas = [c["name"] for c in inspect(engine).get_columns("tareas_tarea")]
    assert "archivada" in columnas

    # Segunda pasada: idempotente (no rompe, no duplica).
    _asegurar_columna_archivada(engine)
    columnas_re = [c["name"] for c in inspect(engine).get_columns("tareas_tarea")]
    assert columnas_re.count("archivada") == 1
