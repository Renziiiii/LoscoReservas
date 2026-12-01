"""Hora en formato 24 hs en TODOS los selectores de las páginas server-rendered.

`<input type="time">` no permite fijar el formato: lo decide el locale del
navegador (con AM/PM si está en inglés) y el atributo `lang` no lo cambia —
Chromium lo ignora (whatwg/html#6698). La solución es app/static/hora24.js,
que reemplaza cada input marcado con `data-hora24` por dos <select> (00-23 y
00-59) y deja el input original como portador oculto del "HH:MM" que viaja
al backend.

Estos tests pinan el contrato con el script (el marcado y su carga). El
comportamiento en el navegador de los dos selectores Svelte del SPA está
cubierto en web/e2e/hora24.spec.ts.
"""

import re

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app

EMBED_KEY = "embed-secret-123"


@pytest.fixture()
def client(tmp_path):
    """App con base temporal + login por bearer (igual que el resto de los
    tests de dashboard)."""
    app = create_app(
        Settings(
            database_path=tmp_path / "reservas.db",
            users="valen:testpass123",
            jwt_secret="test-secret-0123456789abcdef0123456789abcdef",
            iframe_key=EMBED_KEY,
            _env_file=None,
        )
    )
    with TestClient(app) as test_client:
        response = test_client.post(
            "/api/auth/login", data={"username": "valen", "password": "testpass123"}
        )
        assert response.status_code == 200, response.text
        test_client.headers["Authorization"] = f"Bearer {response.json()['access_token']}"
        yield test_client


def _marcados(html: str) -> list[str]:
    """Nombres de los inputs que el script tiene que convertir a 24 hs."""
    nombres = []
    for etiqueta in re.findall(r"<input\b[^>]*>", html):
        if 'type="time"' in etiqueta and "data-hora24" in etiqueta:
            nombres.append(re.search(r'name="([^"]+)"', etiqueta).group(1))
    return nombres


def test_nueva_reserva_marca_la_hora_y_carga_el_script(client):
    response = client.get("/nuevo")
    assert response.status_code == 200
    assert _marcados(response.text) == ["hora"]
    # base.html: el script viaja en todas las páginas del dashboard.
    assert '<script src="/static/hora24.js"' in response.text


def test_editar_reserva_marca_la_hora_con_el_valor_guardado(client):
    creada = client.post(
        "/api/reservas",
        json={
            "nombre": "Ana",
            "telefono": "+54 9 11 5555-1234",
            "fecha": "2026-12-24",
            "hora": "22:45",
            "personas": 2,
        },
    )
    assert creada.status_code == 201, creada.text
    response = client.get(f"/reservas/{creada.json()['id']}/editar")
    assert response.status_code == 200
    assert _marcados(response.text) == ["hora"]
    # El valor sigue en el input: el script lo usa para preseleccionar 22:45.
    assert 'value="22:45"' in response.text


def test_ajustes_marca_las_dos_horas_de_envio(client):
    response = client.get("/ajustes")
    assert response.status_code == 200
    assert _marcados(response.text) == ["hora_confirmacion", "hora_invitados"]
    assert '<script src="/static/hora24.js"' in response.text


def test_iframe_app_marca_la_hora_y_carga_el_script(client):
    response = client.get("/iframe/app", params={"key": EMBED_KEY})
    assert response.status_code == 200
    assert _marcados(response.text) == ["hora"]
    assert '<script src="/static/hora24.js"></script>' in response.text


def test_el_script_se_sirve_desde_static(client):
    response = client.get("/static/hora24.js")
    assert response.status_code == 200
    # Las dos mitades del control: 00..23 y 00..59.
    assert 'for (var h = 0; h < 24; h++)' in response.text
    assert 'for (var m = 0; m < 60; m++)' in response.text
    # El valor sigue siendo "HH:MM" para el backend.
    assert 'input.value = hh.value + ":" + mm.value;' in response.text
