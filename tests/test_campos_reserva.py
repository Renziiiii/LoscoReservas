"""T7 (S8/S9/S10/S12) — campos `sena_abonada` y `motivo` en reservas,
odd/tasks/sector-ubicacion.md.

Cubre:
- POST con los dos campos los guarda y los devuelve (eco);
- POST sin ellos sigue dando 201 con NULLs (S12, mismo criterio que S6);
- PATCH parcial: actualizar uno no toca el otro; vacío/null limpia;
- rechazos: seña negativa y motivo > 60 → 422 sin guardar nada (S9/S10);
- GET /api/reservas (lista y detalle) los devuelve;
- /iframe/reservas.json los expone después de crear (T7, _serialize);
- migración sobre una base con el esquema ANTERIOR de este feature
  (reservas CON sector/ubicacion, SIN las columnas nuevas): create_app
  agrega las cuatro columnas y las filas históricas quedan con NULL.
"""

import sqlite3

from fastapi.testclient import TestClient

from app.config import Settings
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

EMBED_KEY = "embed-secret-123"


def _count_rows(client):
    """Stored rows through the public interface (list endpoint)."""
    return len(client.get("/api/reservas").json())


# --- POST: eco de los dos campos -------------------------------------


def test_post_con_ambos_campos_eco(client):
    response = client.post(
        "/api/reservas",
        json=dict(VALID_PAYLOAD, sena_abonada=5000, motivo="Cumpleaños"),
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["sena_abonada"] == 5000
    assert body["motivo"] == "Cumpleaños"


def test_post_sin_campos_201_con_nulos(client):
    """S12: sin los campos el POST sigue siendo válido (superficies legacy)."""
    response = client.post("/api/reservas", json=VALID_PAYLOAD)
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["sena_abonada"] is None
    assert body["motivo"] is None


def test_post_motivo_vacio_se_guarda_null(client):
    """S10: vacío → None (mismo criterio que sector/ubicacion)."""
    response = client.post(
        "/api/reservas", json=dict(VALID_PAYLOAD, motivo="   ")
    )
    assert response.status_code == 201, response.text
    assert response.json()["motivo"] is None


def test_get_lista_y_detalle_eco(client):
    creado = client.post(
        "/api/reservas",
        json=dict(VALID_PAYLOAD, sena_abonada=2500, motivo="Aniversario"),
    ).json()
    lista = client.get("/api/reservas").json()
    assert lista[0]["sena_abonada"] == 2500
    assert lista[0]["motivo"] == "Aniversario"
    detalle = client.get(f"/api/reservas/{creado['id']}").json()
    assert detalle["sena_abonada"] == 2500
    assert detalle["motivo"] == "Aniversario"


# --- PATCH parcial: un campo no toca al otro -------------------------


def _crear_con_ambos(client) -> dict:
    response = client.post(
        "/api/reservas",
        json=dict(VALID_PAYLOAD, sena_abonada=5000, motivo="Cumpleaños"),
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_patch_actualiza_sena_sin_tocar_motivo(client):
    creado = _crear_con_ambos(client)
    response = client.patch(
        f"/api/reservas/{creado['id']}", json={"sena_abonada": 1500}
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["sena_abonada"] == 1500
    assert body["motivo"] == "Cumpleaños"


def test_patch_actualiza_motivo_sin_tocar_sena(client):
    creado = _crear_con_ambos(client)
    response = client.patch(
        f"/api/reservas/{creado['id']}", json={"motivo": "Cambio de plan"}
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["motivo"] == "Cambio de plan"
    assert body["sena_abonada"] == 5000


def test_patch_limpia_motivo_con_vacio(client):
    creado = _crear_con_ambos(client)
    response = client.patch(f"/api/reservas/{creado['id']}", json={"motivo": ""})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["motivo"] is None
    assert body["sena_abonada"] == 5000


def test_patch_limpia_sena_con_null(client):
    creado = _crear_con_ambos(client)
    response = client.patch(
        f"/api/reservas/{creado['id']}", json={"sena_abonada": None}
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["sena_abonada"] is None
    assert body["motivo"] == "Cumpleaños"


# --- Rechazos: 422 y nada guardado -----------------------------------


def test_sena_negativa_post_422_y_no_guarda(client):
    response = client.post(
        "/api/reservas", json=dict(VALID_PAYLOAD, sena_abonada=-100)
    )
    assert response.status_code == 422
    assert _count_rows(client) == 0


def test_sena_negativa_patch_422_y_no_cambia(client):
    creado = _crear_con_ambos(client)
    response = client.patch(
        f"/api/reservas/{creado['id']}", json={"sena_abonada": -1}
    )
    assert response.status_code == 422
    body = client.get(f"/api/reservas/{creado['id']}").json()
    assert body["sena_abonada"] == 5000


def test_sena_cero_es_valida(client):
    """S9: `>= 0` — el cero es el límite válido (pago completo)."""
    response = client.post(
        "/api/reservas", json=dict(VALID_PAYLOAD, sena_abonada=0)
    )
    assert response.status_code == 201, response.text
    assert response.json()["sena_abonada"] == 0


def test_motivo_largo_post_422_y_no_guarda(client):
    response = client.post(
        "/api/reservas", json=dict(VALID_PAYLOAD, motivo="x" * 61)
    )
    assert response.status_code == 422
    assert _count_rows(client) == 0


def test_motivo_largo_patch_422_y_no_cambia(client):
    creado = _crear_con_ambos(client)
    response = client.patch(
        f"/api/reservas/{creado['id']}", json={"motivo": "y" * 61}
    )
    assert response.status_code == 422
    body = client.get(f"/api/reservas/{creado['id']}").json()
    assert body["motivo"] == "Cumpleaños"


def test_motivo_de_60_es_valido(client):
    """S10: máx 60 — el límite exacto entra."""
    response = client.post(
        "/api/reservas", json=dict(VALID_PAYLOAD, motivo="z" * 60)
    )
    assert response.status_code == 201, response.text
    assert response.json()["motivo"] == "z" * 60


# --- Iframe: /iframe/reservas.json expone los campos ------------------


def _iframe_settings(tmp_path) -> Settings:
    return Settings(
        database_path=tmp_path / "reservas.db",
        users="valen:testpass123",
        jwt_secret="test-secret-0123456789abcdef0123456789abcdef",
        iframe_key=EMBED_KEY,
        _env_file=None,
    )


def test_iframe_json_expone_los_campos(tmp_path):
    app = create_app(_iframe_settings(tmp_path))
    with TestClient(app) as test_client:
        login = test_client.post(
            "/api/auth/login",
            data={"username": "valen", "password": "testpass123"},
        )
        assert login.status_code == 200
        test_client.headers["Authorization"] = f"Bearer {login.json()['access_token']}"
        response = test_client.post(
            "/api/reservas",
            json=dict(VALID_PAYLOAD, sena_abonada=7000, motivo="Firma de contrato"),
        )
        assert response.status_code == 201, response.text

        data = test_client.get(
            "/iframe/reservas.json",
            params={"todas": True, "key": EMBED_KEY},
        )
        assert data.status_code == 200
        filas = data.json()
        assert len(filas) == 1
        assert filas[0]["sena_abonada"] == 7000
        assert filas[0]["motivo"] == "Firma de contrato"


# --- Migración sobre la base del esquema anterior de este feature -----


_ESQUEMA_PREVIO = """
CREATE TABLE reservas (
  id INTEGER PRIMARY KEY,
  nombre VARCHAR(120) NOT NULL,
  telefono VARCHAR(32) NOT NULL,
  fecha DATE NOT NULL,
  hora TIME NOT NULL,
  personas INTEGER,
  estado VARCHAR(20),
  sector VARCHAR(60),
  ubicacion VARCHAR(60),
  detalles TEXT,
  enviar_recordatorio BOOLEAN,
  confirmacion_enviada_at DATETIME,
  invitados_enviada_at DATETIME,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
)
"""


def test_migracion_esquema_anterior(tmp_path):
    """Base creada con el esquema del feature anterior (T1): reservas con
    sector/ubicacion pero SIN sena_abonada/motivo. `create_app` agrega las
    cuatro columnas, la fila histórica conserva su sector y queda con NULL
    en las columnas nuevas, y un POST legacy sigue dando 201."""
    db = tmp_path / "reservas.db"
    conn = sqlite3.connect(db)
    conn.execute(_ESQUEMA_PREVIO)
    conn.execute(
        "INSERT INTO reservas (nombre, telefono, fecha, hora, personas, estado, "
        "sector, ubicacion, enviar_recordatorio) VALUES ('Cliente viejo', "
        "'+5493210987654', '2026-03-20', '21:30', 2, 'pendiente', 'terraza', "
        "'mesa-1', 1)"
    )
    conn.commit()
    conn.close()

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
        assert response.json()["sena_abonada"] is None
        assert response.json()["motivo"] is None

    columnas = {
        row[1] for row in sqlite3.connect(db).execute("PRAGMA table_info(reservas)")
    }
    assert {"sector", "ubicacion", "sena_abonada", "motivo"} <= columnas

    filas = sqlite3.connect(db).execute(
        "SELECT nombre, sector, ubicacion, sena_abonada, motivo "
        "FROM reservas ORDER BY id"
    ).fetchall()
    assert filas == [
        ("Cliente viejo", "terraza", "mesa-1", None, None),
        ("Valen", None, None, None, None),
    ]

    # Idempotente: segundas pasadas no rompen ni duplican columnas.
    engine = create_app(settings).state.engine
    asegurar_columnas_reserva(engine)
    asegurar_columnas_reserva(engine)
    nombres = [row[1] for row in sqlite3.connect(db).execute("PRAGMA table_info(reservas)")]
    assert nombres.count("sena_abonada") == 1
    assert nombres.count("motivo") == 1
