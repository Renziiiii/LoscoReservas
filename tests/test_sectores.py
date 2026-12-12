"""T1 (S1/S3/S6/S7) — Sectores y ubicaciones, odd/tasks/sector-ubicacion.md.

Cubre:
- tablas `sectores` / `ubicaciones` (ubicación colgando de `sector_slug`);
- CRUD `/api/sectores` (+ ubicaciones anidadas) con auth;
- columnas `sector`/`ubicacion` en reservas: par validado, los 422 del par,
  PATCH que limpia una ubicación que ya no corresponde;
- S6: POST legacy sin los campos sigue dando 201;
- migración idempotente `asegurar_columnas_reserva` sobre una base vieja.

Cada rechazo también verifica que los datos guardados quedan intactos.
"""

import sqlite3

from app.main import create_app
from app.sectores import asegurar_columnas_reserva

VALID_PAYLOAD = {
    "nombre": "Valen",
    "telefono": "+54 9 11 5555-1234",
    "fecha": "2026-03-20",
    "hora": "21:30",
    "personas": 4,
    "detalles": "Mesa cerca de la barra",
}


def _count_rows(client):
    """Stored rows through the public interface (list endpoint)."""
    return len(client.get("/api/reservas").json())


def _crear_sector(client, nombre, **extra):
    response = client.post("/api/sectores", json={"nombre": nombre, **extra})
    assert response.status_code == 201, response.text
    return response.json()


def _crear_ubicacion(client, sector_slug, nombre):
    response = client.post(
        f"/api/sectores/{sector_slug}/ubicaciones", json={"nombre": nombre}
    )
    assert response.status_code == 201, response.text
    return response.json()


# --- Auth ---


def test_sectores_requiere_auth(anon_client):
    assert anon_client.get("/api/sectores").status_code in (401, 403)
    assert anon_client.post("/api/sectores", json={"nombre": "X"}).status_code in (401, 403)


# --- GET /api/sectores ---


def test_lista_vacia_en_instalacion_nueva(client):
    """Sin datos inventados: una instalación nueva muestra la lista vacía."""
    response = client.get("/api/sectores")
    assert response.status_code == 200
    assert response.json() == []


def test_lista_anidada_ordenada_por_orden_e_id(client):
    con_orden = _crear_sector(client, "Terraza", orden=2)
    _crear_sector(client, "Salon")  # orden 0 (default), id mayor
    body = client.get("/api/sectores").json()
    assert [s["nombre"] for s in body] == ["Salon", "Terraza"]
    assert con_orden["orden"] == 2
    for sector in body:
        assert set(sector) == {"id", "nombre", "slug", "orden", "ubicaciones"}


# --- POST /api/sectores ---


def test_crear_sector_devuelve_cuerpo(client):
    response = client.post("/api/sectores", json={"nombre": "Terraza"})
    assert response.status_code == 201
    body = response.json()
    assert body["nombre"] == "Terraza"
    assert body["slug"] == "terraza"
    assert body["orden"] == 0
    assert body["ubicaciones"] == []


def test_crear_sector_duplicado_409_y_no_guarda(client):
    _crear_sector(client, "Terraza")
    response = client.post("/api/sectores", json={"nombre": "terraza"})
    assert response.status_code == 409
    assert len(client.get("/api/sectores").json()) == 1


# --- PATCH /api/sectores/{slug} ---


def test_patch_renombra_sector_sin_cambiar_slug(client):
    creado = _crear_sector(client, "Terraza")
    response = client.patch(
        f"/api/sectores/{creado['slug']}", json={"nombre": "Terraza Norte"}
    )
    assert response.status_code == 200
    body = response.json()
    assert body["nombre"] == "Terraza Norte"
    assert body["slug"] == "terraza"


def test_patch_slug_inmutable_422_y_no_cambia(client):
    creado = _crear_sector(client, "Terraza")
    response = client.patch(f"/api/sectores/{creado['slug']}", json={"slug": "otro"})
    assert response.status_code == 422
    assert client.get("/api/sectores").json()[0]["slug"] == "terraza"


def test_patch_sector_inexistente_404(client):
    assert client.patch("/api/sectores/nadie", json={"nombre": "X"}).status_code == 404


# --- Ubicaciones anidadas ---


def test_crear_ubicacion_aparece_anidada(client):
    _crear_sector(client, "Terraza")
    ubic = _crear_ubicacion(client, "terraza", "Mesa 1")
    assert ubic["sector_slug"] == "terraza"
    assert ubic["slug"] == "mesa-1"
    body = client.get("/api/sectores").json()
    assert [u["slug"] for u in body[0]["ubicaciones"]] == ["mesa-1"]


def test_ubicacion_duplicada_en_sector_409_y_no_guarda(client):
    _crear_sector(client, "Terraza")
    _crear_ubicacion(client, "terraza", "Mesa 1")
    response = client.post(
        "/api/sectores/terraza/ubicaciones", json={"nombre": "mesa 1"}
    )
    assert response.status_code == 409
    body = client.get("/api/sectores").json()
    assert len(body[0]["ubicaciones"]) == 1


def test_mismo_slug_de_ubicacion_en_otro_sector_es_valido(client):
    """La unicidad es (sector_slug, slug), no global."""
    _crear_sector(client, "Terraza")
    _crear_sector(client, "Salon")
    _crear_ubicacion(client, "terraza", "Mesa 1")
    response = client.post("/api/sectores/salon/ubicaciones", json={"nombre": "Mesa 1"})
    assert response.status_code == 201, response.text
    slugs = {
        s["slug"]: [u["slug"] for u in s["ubicaciones"]]
        for s in client.get("/api/sectores").json()
    }
    assert slugs == {"terraza": ["mesa-1"], "salon": ["mesa-1"]}


def test_ubicacion_en_sector_inexistente_404(client):
    assert client.post(
        "/api/sectores/nadie/ubicaciones", json={"nombre": "Mesa 1"}
    ).status_code == 404


def test_patch_ubicacion_renombra_sin_cambiar_slug(client):
    _crear_sector(client, "Terraza")
    _crear_ubicacion(client, "terraza", "Mesa 1")
    response = client.patch(
        "/api/sectores/terraza/ubicaciones/mesa-1", json={"nombre": "Mesa 1 Norte"}
    )
    assert response.status_code == 200
    body = client.get("/api/sectores").json()
    assert body[0]["ubicaciones"][0]["nombre"] == "Mesa 1 Norte"
    assert body[0]["ubicaciones"][0]["slug"] == "mesa-1"


def test_delete_ubicacion_libre_y_en_uso_409(client):
    _crear_sector(client, "Terraza")
    _crear_ubicacion(client, "terraza", "Mesa 1")
    _crear_ubicacion(client, "terraza", "Mesa 2")
    client.post("/api/reservas", json=dict(VALID_PAYLOAD, sector="terraza", ubicacion="mesa-1"))
    en_uso = client.delete("/api/sectores/terraza/ubicaciones/mesa-1")
    assert en_uso.status_code == 409
    body = client.get("/api/sectores").json()
    assert [u["slug"] for u in body[0]["ubicaciones"]] == ["mesa-1", "mesa-2"]
    libre = client.delete("/api/sectores/terraza/ubicaciones/mesa-2")
    assert libre.status_code == 200
    body = client.get("/api/sectores").json()
    assert [u["slug"] for u in body[0]["ubicaciones"]] == ["mesa-1"]


# --- DELETE /api/sectores/{slug} (S7: guards) ---


def test_delete_sector_libre_borra_sus_ubicaciones(client):
    _crear_sector(client, "Terraza")
    _crear_ubicacion(client, "terraza", "Mesa 1")
    response = client.delete("/api/sectores/terraza")
    assert response.status_code == 200
    assert response.json() == {"eliminado": "terraza"}
    assert client.get("/api/sectores").json() == []


def test_delete_sector_con_reservas_409_y_no_borra(client):
    _crear_sector(client, "Terraza")
    client.post("/api/reservas", json=dict(VALID_PAYLOAD, sector="terraza"))
    response = client.delete("/api/sectores/terraza")
    assert response.status_code == 409
    assert [s["slug"] for s in client.get("/api/sectores").json()] == ["terraza"]


def test_delete_sector_con_ubicacion_en_uso_409(client):
    """Una ubicación libre no impide borrar el sector, pero una en uso sí."""
    _crear_sector(client, "Terraza")
    _crear_ubicacion(client, "terraza", "Mesa 1")
    client.post(
        "/api/reservas", json=dict(VALID_PAYLOAD, sector="terraza", ubicacion="mesa-1")
    )
    response = client.delete("/api/sectores/terraza")
    assert response.status_code == 409
    body = client.get("/api/sectores").json()
    assert [s["slug"] for s in body] == ["terraza"]
    assert [u["slug"] for u in body[0]["ubicaciones"]] == ["mesa-1"]


def test_delete_sector_inexistente_404(client):
    assert client.delete("/api/sectores/nadie").status_code == 404


# --- Contrato de reservas: par sector/ubicación ---


def test_reserva_con_par_valido_201_y_eco(client):
    _crear_sector(client, "Terraza")
    _crear_ubicacion(client, "terraza", "Mesa 1")
    response = client.post(
        "/api/reservas", json=dict(VALID_PAYLOAD, sector="terraza", ubicacion="mesa-1")
    )
    assert response.status_code == 201
    body = response.json()
    assert body["sector"] == "terraza"
    assert body["ubicacion"] == "mesa-1"
    assert client.get(f"/api/reservas/{body['id']}").json()["sector"] == "terraza"


def test_reserva_sector_solo_201(client):
    _crear_sector(client, "Terraza")
    response = client.post("/api/reservas", json=dict(VALID_PAYLOAD, sector="terraza"))
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["sector"] == "terraza"
    assert body["ubicacion"] is None


def test_reserva_sector_desconocido_422_y_no_guarda(client):
    response = client.post("/api/reservas", json=dict(VALID_PAYLOAD, sector="no-existe"))
    assert response.status_code == 422
    assert "no-existe" in response.json()["detail"]
    assert _count_rows(client) == 0


def test_reserva_ubicacion_sin_sector_422_y_no_guarda(client):
    response = client.post(
        "/api/reservas", json=dict(VALID_PAYLOAD, ubicacion="mesa-1")
    )
    assert response.status_code == 422
    assert "elegí un sector" in response.json()["detail"]
    assert _count_rows(client) == 0


def test_reserva_ubicacion_de_otro_sector_422_y_no_guarda(client):
    _crear_sector(client, "Terraza")
    _crear_sector(client, "Salon")
    _crear_ubicacion(client, "terraza", "Mesa 1")
    response = client.post(
        "/api/reservas", json=dict(VALID_PAYLOAD, sector="salon", ubicacion="mesa-1")
    )
    assert response.status_code == 422
    assert _count_rows(client) == 0


def test_reserva_legacy_sin_campos_201(client):
    """S6: sin los campos el POST sigue siendo válido (páginas Jinja legacy)."""
    response = client.post("/api/reservas", json=VALID_PAYLOAD)
    assert response.status_code == 201
    body = response.json()
    assert body["sector"] is None
    assert body["ubicacion"] is None
    assert _count_rows(client) == 1


def test_patch_reserva_par_valido(client):
    _crear_sector(client, "Terraza")
    _crear_sector(client, "Salon")
    _crear_ubicacion(client, "salon", "Mesa 5")
    creado = client.post("/api/reservas", json=VALID_PAYLOAD).json()
    response = client.patch(
        f"/api/reservas/{creado['id']}", json={"sector": "salon", "ubicacion": "mesa-5"}
    )
    assert response.status_code == 200
    body = response.json()
    assert body["sector"] == "salon"
    assert body["ubicacion"] == "mesa-5"
    assert body["nombre"] == creado["nombre"]  # untouched


def test_patch_reserva_cambia_sector_y_limpia_ubicacion_vieja(client):
    _crear_sector(client, "Terraza")
    _crear_sector(client, "Salon")
    _crear_ubicacion(client, "terraza", "Mesa 1")
    creado = client.post(
        "/api/reservas", json=dict(VALID_PAYLOAD, sector="terraza", ubicacion="mesa-1")
    ).json()
    response = client.patch(f"/api/reservas/{creado['id']}", json={"sector": "salon"})
    assert response.status_code == 200
    body = response.json()
    assert body["sector"] == "salon"
    assert body["ubicacion"] is None  # ya no corresponde al sector nuevo


def test_patch_reserva_ubicacion_invalida_422_y_no_cambia(client):
    _crear_sector(client, "Terraza")
    _crear_sector(client, "Salon")
    _crear_ubicacion(client, "terraza", "Mesa 1")
    creado = client.post(
        "/api/reservas", json=dict(VALID_PAYLOAD, sector="terraza", ubicacion="mesa-1")
    ).json()
    response = client.patch(
        f"/api/reservas/{creado['id']}", json={"ubicacion": "mesa-9"}
    )
    assert response.status_code == 422
    body = client.get(f"/api/reservas/{creado['id']}").json()
    assert body["sector"] == "terraza"
    assert body["ubicacion"] == "mesa-1"


def test_patch_reserva_ubicacion_sin_sector_422(client):
    creado = client.post("/api/reservas", json=VALID_PAYLOAD).json()
    response = client.patch(
        f"/api/reservas/{creado['id']}", json={"ubicacion": "mesa-1"}
    )
    assert response.status_code == 422
    assert "elegí un sector" in response.json()["detail"]
    body = client.get(f"/api/reservas/{creado['id']}").json()
    assert body["ubicacion"] is None


def test_patch_reserva_limpia_par_completo(client):
    """Mandar ambos vacíos borra la asignación."""
    _crear_sector(client, "Terraza")
    _crear_ubicacion(client, "terraza", "Mesa 1")
    creado = client.post(
        "/api/reservas", json=dict(VALID_PAYLOAD, sector="terraza", ubicacion="mesa-1")
    ).json()
    response = client.patch(
        f"/api/reservas/{creado['id']}", json={"sector": "", "ubicacion": ""}
    )
    assert response.status_code == 200
    body = response.json()
    assert body["sector"] is None
    assert body["ubicacion"] is None


# --- Migración idempotente sobre una base vieja ---


_ESQUEMA_VIEJO = """
CREATE TABLE reservas (
  id INTEGER PRIMARY KEY,
  nombre VARCHAR(120) NOT NULL,
  telefono VARCHAR(32) NOT NULL,
  fecha DATE NOT NULL,
  hora TIME NOT NULL,
  personas INTEGER,
  estado VARCHAR(20),
  detalles TEXT,
  enviar_recordatorio BOOLEAN,
  confirmacion_enviada_at DATETIME,
  invitados_enviada_at DATETIME,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
)
"""


def test_migracion_sobre_base_vieja(tmp_path):
    """Una base creada antes del feature: la tabla `reservas` sin las columnas
    nuevas sobrevive al arranque, gana las columnas por PRAGMA/ALTER y la fila
    histórica queda intacta (y sigue aceptando POSTs sin los campos)."""
    db = tmp_path / "reservas.db"
    conn = sqlite3.connect(db)
    conn.execute(_ESQUEMA_VIEJO)
    conn.execute(
        "INSERT INTO reservas (nombre, telefono, fecha, hora, personas, estado, "
        "enviar_recordatorio) VALUES ('Cliente viejo', '+5493210987654', "
        "'2026-03-20', '21:30', 2, 'pendiente', 1)"
    )
    conn.commit()
    conn.close()

    from app.config import Settings
    from fastapi.testclient import TestClient

    settings = Settings(
        database_path=db,
        users="valen:testpass123",
        jwt_secret="test-secret-0123456789abcdef0123456789abcdef",
        _env_file=None,
    )
    with TestClient(create_app(settings)) as test_client:
        login = test_client.post(
            "/api/auth/login",
            data={"username": "valen", "password": "testpass123"},
        )
        assert login.status_code == 200
        test_client.headers["Authorization"] = f"Bearer {login.json()['access_token']}"
        # La fila histórica no rompe la API; un POST legacy sin los campos, 201.
        response = test_client.post("/api/reservas", json=VALID_PAYLOAD)
        assert response.status_code == 201, response.text
        assert response.json()["sector"] is None

    columnas = {row[1] for row in sqlite3.connect(db).execute("PRAGMA table_info(reservas)")}
    assert {"sector", "ubicacion"} <= columnas

    filas = sqlite3.connect(db).execute(
        "SELECT nombre, telefono, estado, sector, ubicacion FROM reservas ORDER BY id"
    ).fetchall()
    assert filas == [
        ("Cliente viejo", "+5493210987654", "pendiente", None, None),
        ("Valen", "+5491155551234", "pendiente", None, None),
    ]

    # Idempotente: segunda pasada no rompe ni duplica columnas.
    engine = create_app(settings).state.engine
    asegurar_columnas_reserva(engine)
    asegurar_columnas_reserva(engine)
    nombres = [row[1] for row in sqlite3.connect(db).execute("PRAGMA table_info(reservas)")]
    assert nombres.count("sector") == 1
    assert nombres.count("ubicacion") == 1


# --- S7: renombrar no puede duplicar un nombre visible ----------------
# `Sector.nombre` es UNIQUE en el modelo: sin este guard, el rename
# explotaba con IntegrityError (500) en vez de un 409 legible. El slug no
# cambia al renombrar, así que la unicidad del nombre es la única regla.


def test_patch_sector_a_un_nombre_existente_409_y_no_cambia(client):
    client.post("/api/sectores", json={"nombre": "Terraza"})
    client.post("/api/sectores", json={"nombre": "Planta"})

    response = client.patch("/api/sectores/planta", json={"nombre": "Terraza"})

    assert response.status_code == 409
    nombres = [s["nombre"] for s in client.get("/api/sectores").json()]
    assert nombres == ["Terraza", "Planta"]


def test_patch_ubicacion_a_un_nombre_del_mismo_sector_409_y_no_cambia(client):
    client.post("/api/sectores", json={"nombre": "Terraza"})
    client.post("/api/sectores/terraza/ubicaciones", json={"nombre": "Mesa 1"})
    client.post("/api/sectores/terraza/ubicaciones", json={"nombre": "Mesa 2"})

    response = client.patch(
        "/api/sectores/terraza/ubicaciones/mesa-2", json={"nombre": "Mesa 1"}
    )

    assert response.status_code == 409
    sector = client.get("/api/sectores").json()[0]
    assert [u["nombre"] for u in sector["ubicaciones"]] == ["Mesa 1", "Mesa 2"]


def test_patch_ubicacion_al_mismo_nombre_de_otro_sector_es_valido(client):
    client.post("/api/sectores", json={"nombre": "Terraza"})
    client.post("/api/sectores", json={"nombre": "Planta"})
    client.post("/api/sectores/terraza/ubicaciones", json={"nombre": "Mesa 1"})
    client.post("/api/sectores/planta/ubicaciones", json={"nombre": "Mesa 2"})

    response = client.patch(
        "/api/sectores/planta/ubicaciones/mesa-2", json={"nombre": "Mesa 1"}
    )

    assert response.status_code == 200
    assert response.json()["nombre"] == "Mesa 1"
