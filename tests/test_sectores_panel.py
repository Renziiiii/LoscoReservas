"""T2 (S2) — Panel de Sectores y ubicaciones en /ajustes/sectores,
odd/tasks/sector-ubicacion.md.

Cubre:
- GET /ajustes/sectores: página 200 server-rendered desde la DB (sin fetch
  a /api/sectores desde el JS de la página) y link nuevo del sidebar en
  /ajustes y /ajustes/tags;
- alta desde el form único (`POST /ajustes/sectores/guardar`): sector y
  ubicación nueva dentro de su sector;
- renombre que cambia el nombre visible sin cambiar el slug;
- borrado libre → desaparece; borrado en uso → banner de error y la fila
  queda en la página y en GET /api/sectores (409 del API, sin 500).

Los guards NO se duplican: la página llama a las funciones de app/sectores.py.
"""

RESERVA_BASE = {
    "nombre": "Valen",
    "telefono": "+5493512600001",
    "fecha": "2026-03-21",
    "hora": "20:00",
    "personas": 2,
}


def _crear_sector(client, nombre):
    response = client.post("/api/sectores", json={"nombre": nombre})
    assert response.status_code == 201, response.text
    return response.json()


def _crear_ubicacion(client, sector_slug, nombre):
    response = client.post(
        f"/api/sectores/{sector_slug}/ubicaciones", json={"nombre": nombre}
    )
    assert response.status_code == 201, response.text
    return response.json()


def _sector(client, slug):
    for sector in client.get("/api/sectores").json():
        if sector["slug"] == slug:
            return sector
    return None


# --- auth de la página ---


def test_anonimo_sectores_redirige_a_login(anon_client):
    response = anon_client.get("/ajustes/sectores", follow_redirects=False)
    assert response.status_code == 303
    assert response.headers["location"] == "/login"


# --- GET /ajustes/sectores ---


def test_pagina_200_con_sector_y_ubicaciones(client):
    """S2: la página lista lo configurado en la DB y arma el form único con
    un botón Eliminar por tarjeta."""
    _crear_sector(client, "Terraza")
    _crear_ubicacion(client, "terraza", "Mesa 1")
    response = client.get("/ajustes/sectores")
    assert response.status_code == 200
    html = response.text
    assert "Terraza" in html
    assert "Mesa 1" in html
    assert html.count('action="/ajustes/sectores/guardar"') == 1
    # Cada Eliminar pertenece a su propio form (no al de guardado): ver
    # test_enter_guarda_y_no_dispara_eliminar para el porqué.
    assert 'action="/ajustes/sectores/terraza/eliminar"' in html
    assert 'action="/ajustes/sectores/terraza/ubicaciones/mesa-1/eliminar"' in html
    assert 'form="eliminar-sector-' in html
    assert 'name="nuevo_sector"' in html


def test_link_sidebar_en_ajustes_y_tags(client):
    """El tercer link del sidebar se agrega en las otras dos páginas."""
    for url in ("/ajustes", "/ajustes/tags"):
        html = client.get(url).text
        assert 'href="/ajustes/sectores"' in html, url


# --- alta desde el form ---


def test_alta_sector_desde_el_form(client):
    response = client.post(
        "/ajustes/sectores/guardar", data={"nuevo_sector": "Terraza"},
        follow_redirects=False,
    )
    assert response.status_code == 303
    assert response.headers["location"].startswith("/ajustes/sectores")
    assert _sector(client, "terraza") is not None


def test_alta_ubicacion_desde_el_form(client):
    """S3: la ubicación nueva cuelga del sector elegido."""
    _crear_sector(client, "Terraza")
    response = client.post(
        "/ajustes/sectores/guardar",
        data={"nueva_ubicacion_sector": "terraza", "nueva_ubicacion_nombre": "Mesa 1"},
        follow_redirects=False,
    )
    assert response.status_code == 303
    body = client.get("/api/sectores").json()
    assert [u["slug"] for u in body[0]["ubicaciones"]] == ["mesa-1"]


def test_alta_sector_duplicada_banner_y_no_duplica(client):
    _crear_sector(client, "Terraza")
    response = client.post(
        "/ajustes/sectores/guardar", data={"nuevo_sector": "terraza"},
        follow_redirects=False,
    )
    assert response.status_code == 303
    assert "error" in response.headers["location"]
    assert len(client.get("/api/sectores").json()) == 1


# --- renombre desde el form ---


def test_renombre_sector_cambia_nombre_visible_sin_slug(client):
    sector = _crear_sector(client, "Terraza")
    response = client.post(
        "/ajustes/sectores/guardar",
        data={f"sector_nombre_{sector['id']}": "Terraza Norte"},
        follow_redirects=False,
    )
    assert response.status_code == 303
    body = _sector(client, "terraza")
    assert body["nombre"] == "Terraza Norte"
    assert body["slug"] == "terraza"  # el slug es inmutable
    assert "Terraza Norte" in client.get("/ajustes/sectores").text


def test_renombre_ubicacion_cambia_nombre_sin_slug(client):
    _crear_sector(client, "Terraza")
    ubicacion = _crear_ubicacion(client, "terraza", "Mesa 1")
    response = client.post(
        "/ajustes/sectores/guardar",
        data={f"ubicacion_nombre_{ubicacion['id']}": "Mesa 1 Norte"},
        follow_redirects=False,
    )
    assert response.status_code == 303
    body = client.get("/api/sectores").json()[0]["ubicaciones"][0]
    assert body["nombre"] == "Mesa 1 Norte"
    assert body["slug"] == "mesa-1"


def test_renombre_nombre_vacio_banner_sin_cambio(client):
    sector = _crear_sector(client, "Terraza")
    response = client.post(
        "/ajustes/sectores/guardar",
        data={f"sector_nombre_{sector['id']}": ""},
        follow_redirects=False,
    )
    assert response.status_code == 303
    assert "error" in response.headers["location"]
    assert _sector(client, "terraza")["nombre"] == "Terraza"


# --- borrado ---


def test_borrado_sector_libre_desaparece(client):
    _crear_sector(client, "Terraza")
    _crear_ubicacion(client, "terraza", "Mesa 1")  # libre: se borra con él
    response = client.post(
        "/ajustes/sectores/terraza/eliminar", follow_redirects=False
    )
    assert response.status_code == 303
    assert "error" not in response.headers["location"]
    assert client.get("/api/sectores").json() == []


def test_borrado_ubicacion_libre_desaparece(client):
    _crear_sector(client, "Terraza")
    _crear_ubicacion(client, "terraza", "Mesa 1")
    response = client.post(
        "/ajustes/sectores/terraza/ubicaciones/mesa-1/eliminar",
        follow_redirects=False,
    )
    assert response.status_code == 303
    assert "error" not in response.headers["location"]
    body = client.get("/api/sectores").json()
    assert body[0]["ubicaciones"] == []
    assert [s["slug"] for s in body] == ["terraza"]


def test_borrado_sector_en_uso_banner_y_fila_intacta(client):
    """S7 vía panel: el 409 del API vuelve como banner, la fila queda en la
    página y en GET /api/sectores; nunca un 500."""
    _crear_sector(client, "Terraza")
    crear = client.post("/api/reservas", json=dict(RESERVA_BASE, sector="terraza"))
    assert crear.status_code == 201, crear.text
    response = client.post(
        "/ajustes/sectores/terraza/eliminar", follow_redirects=False
    )
    assert response.status_code == 303
    assert "error" in response.headers["location"]
    pagina = client.get(response.headers["location"])
    assert pagina.status_code == 200
    assert "reasignalas" in pagina.text  # banner con el motivo del guard
    assert "Terraza" in pagina.text  # la fila sigue
    assert [s["slug"] for s in client.get("/api/sectores").json()] == ["terraza"]


def test_borrado_ubicacion_en_uso_banner_y_fila_intacta(client):
    _crear_sector(client, "Terraza")
    _crear_ubicacion(client, "terraza", "Mesa 1")
    crear = client.post(
        "/api/reservas",
        json=dict(RESERVA_BASE, sector="terraza", ubicacion="mesa-1"),
    )
    assert crear.status_code == 201, crear.text
    response = client.post(
        "/ajustes/sectores/terraza/ubicaciones/mesa-1/eliminar",
        follow_redirects=False,
    )
    assert response.status_code == 303
    assert "error" in response.headers["location"]
    pagina = client.get(response.headers["location"])
    assert pagina.status_code == 200
    assert "reasignalas" in pagina.text
    assert "Mesa 1" in pagina.text
    body = client.get("/api/sectores").json()
    assert [u["slug"] for u in body[0]["ubicaciones"]] == ["mesa-1"]


# --- Enter no puede borrar (bug reportado por el usuario, 2026-12-10) ---
# Enter en un input hace *implicit submission* con el PRIMER submit del
# form. Si los botones Eliminar son submit del form principal con
# `formaction`, escribir una ubicación nueva y apretar Enter pedía
# confirmación para borrar el sector. Regla: el único submit del form
# principal es Guardar; cada Eliminar va en su propio <form> vacío y se
# asocia con el atributo `form` del botón.


def test_enter_guarda_y_no_dispara_eliminar(client):
    _crear_sector(client, "Terraza")
    _crear_ubicacion(client, "terraza", "Mesa 1")
    _crear_sector(client, "Planta Alta")

    html = client.get("/ajustes/sectores").text
    principal = html.split('action="/ajustes/sectores/guardar"', 1)[1].split("</form>", 1)[0]

    # Nada dentro del form de guardado puede redirigir el submit.
    assert "formaction=" not in principal
    assert "formmethod=" not in principal
    # Cada Eliminar declara a qué form pertenece (los vacíos de más abajo).
    assert 'form="eliminar-sector-' in principal
    assert 'form="eliminar-ubicacion-' in principal
    # Y esos forms existen, apuntando a los endpoints de borrado.
    assert 'id="eliminar-sector-' in html
    assert "/eliminar" in html
