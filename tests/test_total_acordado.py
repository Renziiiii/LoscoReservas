"""Campo `total_acordado` en reservas — total acordado en pesos enteros,
opcional (NULL = sin total), junto a `sena_abonada`.

Cubre:
- POST con el campo lo guarda y lo devuelve (eco);
- POST sin él sigue dando 201 con NULL (legacy, mismo criterio que S12);
- PATCH parcial: actualizar `sena_abonada` no toca `total_acordado`;
  vacío/null limpia; negativo → 422 sin guardar nada;
- GET /api/reservas (lista y detalle) lo devuelve;
- /iframe/reservas.json lo expone después de crear;
- migración: base con esquema previo (sin la columna) → create_app la
  agrega y la fila histórica queda NULL.
"""

import sqlite3

from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app

VALID_PAYLOAD = {
    "nombre": "Valen",
    "telefono": "+54 9 11 5555-1234",
    "fecha": "2026-03-20",
    "hora": "21:30",
    "personas": 4,
    "detalles": "Mesa cerca de la barra",
}

EMBED_KEY = "embed-secret-123"


def test_post_con_total_acordado_eco(client):
    response = client.post(
        "/api/reservas", json=dict(VALID_PAYLOAD, total_acordado=85000)
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["total_acordado"] == 85000
    assert body["sena_abonada"] is None


def test_post_legacy_sin_total(client):
    response = client.post("/api/reservas", json=VALID_PAYLOAD)
    assert response.status_code == 201, response.text
    assert response.json()["total_acordado"] is None


def test_get_lista_y_detalle(client):
    creado = client.post(
        "/api/reservas", json=dict(VALID_PAYLOAD, total_acordado=120000)
    ).json()
    lista = client.get("/api/reservas").json()
    assert lista[0]["total_acordado"] == 120000
    detalle = client.get(f"/api/reservas/{creado['id']}").json()
    assert detalle["total_acordado"] == 120000


def test_patch_parcial_no_toca_el_otro(client):
    creado = client.post(
        "/api/reservas",
        json=dict(VALID_PAYLOAD, sena_abonada=5000, total_acordado=85000),
    ).json()
    body = client.patch(
        f"/api/reservas/{creado['id']}", json={"sena_abonada": 1500}
    ).json()
    assert body["sena_abonada"] == 1500
    assert body["total_acordado"] == 85000


def test_patch_null_limpia(client):
    creado = client.post(
        "/api/reservas", json=dict(VALID_PAYLOAD, total_acordado=85000)
    ).json()
    body = client.patch(
        f"/api/reservas/{creado['id']}", json={"total_acordado": None}
    ).json()
    assert body["total_acordado"] is None


def test_negativo_422_sin_guardar(client):
    response = client.post(
        "/api/reservas", json=dict(VALID_PAYLOAD, total_acordado=-100)
    )
    assert response.status_code == 422
    creado = client.post(
        "/api/reservas", json=dict(VALID_PAYLOAD, total_acordado=85000)
    ).json()
    response = client.patch(
        f"/api/reservas/{creado['id']}", json={"total_acordado": -1}
    )
    assert response.status_code == 422
    assert client.get(f"/api/reservas/{creado['id']}").json()["total_acordado"] == 85000


def test_cero_se_guarda(client):
    response = client.post(
        "/api/reservas", json=dict(VALID_PAYLOAD, total_acordado=0)
    )
    assert response.status_code == 201
    assert response.json()["total_acordado"] == 0


def _iframe_settings(tmp_path) -> Settings:
    return Settings(
        database_path=tmp_path / "reservas.db",
        users="valen:testpass123",
        jwt_secret="test-secret-0123456789abcdef0123456789abcdef",
        iframe_key=EMBED_KEY,
        _env_file=None,
    )


def test_iframe_serializa_total(tmp_path):
    with TestClient(create_app(_iframe_settings(tmp_path))) as test_client:
        login = test_client.post(
            "/api/auth/login",
            data={"username": "valen", "password": "testpass123"},
        )
        assert login.status_code == 200
        test_client.headers["Authorization"] = f"Bearer {login.json()['access_token']}"
        creado = test_client.post(
            "/api/reservas", json=dict(VALID_PAYLOAD, total_acordado=95000)
        ).json()
        data = test_client.get(
            "/iframe/reservas.json",
            params={"todas": True, "key": EMBED_KEY},
        )
        assert data.status_code == 200
        fila = next(r for r in data.json() if r["id"] == creado["id"])
        assert fila["total_acordado"] == 95000


_ESQUEMA_PREVIO = """
CREATE TABLE reservas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre VARCHAR(120) NOT NULL,
    telefono VARCHAR(32) NOT NULL,
    fecha DATE NOT NULL,
    hora TIME NOT NULL,
    personas INTEGER DEFAULT 1,
    estado VARCHAR(20) DEFAULT 'pendiente',
    sector VARCHAR(60),
    ubicacion VARCHAR(60),
    sena_abonada INTEGER,
    motivo VARCHAR(60),
    detalles TEXT,
    enviar_recordatorio BOOLEAN DEFAULT 1,
    confirmacion_enviada_at DATETIME,
    invitados_enviada_at DATETIME,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
)
"""


def test_migracion_agrega_columna(tmp_path):
    """Base con el esquema anterior (sin `total_acordada`): create_app la
    agrega y la fila histórica queda NULL; un POST legacy sigue dando 201."""
    db = tmp_path / "reservas.db"
    conn = sqlite3.connect(db)
    conn.execute(_ESQUEMA_PREVIO)
    conn.execute(
        "INSERT INTO reservas (nombre, telefono, fecha, hora, personas, estado, "
        "enviar_recordatorio) VALUES ('Cliente viejo', '+5493210987654', "
        "'2026-03-20', '21:30', 2, 'pendiente', 1)"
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
        response = test_client.post("/api/reservas", json=VALID_PAYLOAD)
        assert response.status_code == 201, response.text
        assert response.json()["total_acordado"] is None

    columnas = {
        row[1] for row in sqlite3.connect(db).execute("PRAGMA table_info(reservas)")
    }
    assert "total_acordado" in columnas

    filas = sqlite3.connect(db).execute(
        "SELECT total_acordado FROM reservas ORDER BY id"
    ).fetchall()
    assert filas == [(None,), (None,)]
