import { expect, test, type Page } from "@playwright/test";

/**
 * resumen-diario (T5): panel "Resumen Diario" + selector de vistas del
 * header (T3).
 *
 * Lo observable que se pina:
 *  - la app abre en `Resumen Diario` (S3) con las 6 pestañas del header;
 *  - los totales del día (reservas, señas, personas, % del aforo y
 *    leyenda de sectores) salen de los datos mockeados (S2/S6);
 *  - los chips de estado, el select de sector y el buscador filtran la
 *    lista (S2.4);
 *  - "Marcar llegada" no aparece sin `estado_llegada` (S5) y, con uno
 *    configurado, manda PATCH /api/reservas/{id} con ese slug;
 *  - cambiar a `Mes` muestra la grilla del calendario y FullCalendar ya
 *    no tiene sus propios botones de vista (S1).
 *
 * El backend no corre: la API se mockea con page.route, igual que en
 * tema.spec.ts / sectores.spec.ts.
 */

const HOY = new Date().toLocaleDateString("sv");

const ESTADOS = [
  { nombre: "Pendiente", slug: "pendiente", color: "#f0a500", etiqueta_chatwoot: null, envia_recordatorio: false },
  { nombre: "Confirmada (oficial)", slug: "confirmada", color: "#00b877", etiqueta_chatwoot: null, envia_recordatorio: true },
  { nombre: "Check-in", slug: "check-in", color: "#0ea5e9", etiqueta_chatwoot: null, envia_recordatorio: false },
  { nombre: "Cancelada", slug: "cancelada", color: "#e54666", etiqueta_chatwoot: null, envia_recordatorio: false },
];

const SECTORES = [
  {
    id: 1,
    nombre: "Salón",
    slug: "salon",
    orden: 0,
    ubicaciones: [
      { id: 1, sector_slug: "salon", nombre: "MESA 11", slug: "ventana", orden: 0 },
      { id: 2, sector_slug: "salon", nombre: "Barra Alta", slug: "barra", orden: 1 },
    ],
  },
  {
    id: 2,
    nombre: "Patio",
    slug: "patio",
    orden: 1,
    ubicaciones: [{ id: 3, sector_slug: "patio", nombre: "Jardín", slug: "jardin", orden: 0 }],
  },
  { id: 3, nombre: "Terraza", slug: "terraza", orden: 2, ubicaciones: [] },
];

/** 5 reservas del día. El artboard manda: las canceladas NO ocupan
 * lugar, así que personas/aforo/barra cuentan sólo las 4 vigentes →
 * 30+28+13+12 = 83 personas sobre aforo 120 → 69%. El total de reservas
 * (5) y las señas sí incluyen a la cancelada: 447.042 + 300.000 =
 * $747.042. El conteo de llegadas usa las vigentes como denominador:
 * "1 de 4 llegaron" (check-in sobre las 4 vigentes). Sectores vigentes: Salón
 * 30+13=43, Patio 0 (su única reserva está cancelada), Terraza 12, Sin
 * asignar 28. */
const RESERVAS = [
  {
    id: 1,
    nombre: "Julian Suarez",
    telefono: "+5493210000001",
    fecha: HOY,
    hora: "21:00:00",
    personas: 30,
    estado: "confirmada",
    sector: "salon",
    ubicacion: "ventana",
    sena_abonada: 447042,
    motivo: "Cumpleaños",
    detalles: null,
    enviar_recordatorio: true,
  },
  {
    id: 2,
    nombre: "Agustina Gomez",
    telefono: "+5493210000002",
    fecha: HOY,
    hora: "21:30:00",
    personas: 28,
    estado: "pendiente",
    sector: null,
    ubicacion: null,
    sena_abonada: null,
    motivo: null,
    detalles: null,
    enviar_recordatorio: true,
  },
  {
    id: 3,
    nombre: "Rocio Carrizo",
    telefono: "+5493210000003",
    fecha: HOY,
    hora: "21:30:00",
    personas: 13,
    estado: "check-in",
    sector: "salon",
    ubicacion: "barra",
    sena_abonada: 300000,
    motivo: null,
    detalles: null,
    enviar_recordatorio: false,
  },
  {
    id: 4,
    nombre: "José Ibáñez",
    telefono: "+5493210000004",
    fecha: HOY,
    hora: "20:30:00",
    personas: 12,
    estado: "confirmada",
    sector: "terraza",
    ubicacion: null,
    sena_abonada: null,
    motivo: "Aniversario",
    detalles: null,
    enviar_recordatorio: true,
  },
  {
    id: 5,
    nombre: "Camila Torres",
    telefono: "+5493210000005",
    fecha: HOY,
    hora: "22:00:00",
    personas: 8,
    estado: "cancelada",
    sector: "patio",
    ubicacion: "jardin",
    sena_abonada: null,
    motivo: null,
    detalles: "Se_suspende_si_llueve",
    enviar_recordatorio: false,
  },
];

function ajustes(estadoLlegada: string | null) {
  return {
    hora_confirmacion: "10:00",
    hora_invitados: "15:00",
    plantilla_confirmacion: "Hola {nombre}",
    plantilla_invitados: "Hola {nombre}",
    tag_disparadora: "confirmar",
    horas_sin_interaccion: 24,
    aforo: 120,
    estado_llegada: estadoLlegada,
  };
}

/** Filas de reserva visibles en el panel. El badge "N visibles" salió de
 * la UI: la lista misma es la fuente de verdad de cuántas se ven. */
const filas = (page: Page) =>
  page.locator('[aria-label="Detalles de cada reserva"] ul > li');

async function mockDashboardApi(page: Page, estadoLlegada: string | null = "check-in") {
  await page.route("**/api/estados*", (route) => route.fulfill({ json: ESTADOS }));
  await page.route("**/api/sectores*", (route) => route.fulfill({ json: SECTORES }));
  await page.route("**/api/reservas**", (route) => {
    if (route.request().method() === "PATCH") {
      // El PATCH éxito: devuelve la reserva con el estado del body.
      const body = JSON.parse(route.request().postData() ?? "{}");
      const id = Number(route.request().url().match(/reservas\/(\d+)/)?.[1]);
      return route.fulfill({ json: { ...RESERVAS.find((r) => r.id === id), estado: body.estado } });
    }
    return route.fulfill({ json: RESERVAS });
  });
  await page.route("**/api/ajustes*", (route) => route.fulfill({ json: ajustes(estadoLlegada) }));
}

test.describe("Resumen Diario", () => {
  test("abre por defecto en Resumen Diario con las 6 pestañas", async ({ page }) => {
    await mockDashboardApi(page);
    await page.goto("/static/calendar/index.html");

    // S3: el panel del día es lo primero que se ve; el calendario no.
    await expect(page.getByRole("heading", { name: "Detalles de cada reserva" })).toBeVisible();
    await expect(page.locator(".fc-host")).toHaveCount(0);

    // S1: las seis vistas en el header, con la activa seleccionada.
    const tabs = page.getByRole("tab");
    await expect(tabs).toHaveText([
      "Resumen Diario",
      "Año",
      "Mes",
      "Semana",
      "Día",
      "Agenda",
    ]);
    await expect(page.getByRole("tab", { name: "Resumen Diario" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tab", { name: "Mes" })).toHaveAttribute("aria-selected", "false");
  });

  test("Fecha de servicio: «Hoy» entre flechas y bloque de fecha centrado vertical", async ({ page }) => {
    await mockDashboardApi(page);
    await page.goto("/static/calendar/index.html");

    // El bloque Martes + fecha larga queda pegado a la izquierda pero
    // centrado verticalmente en el espacio libre de la tarjeta.
    const dia = page.getByTestId("dia-semana");
    const fechaLarga = page.getByTestId("fecha-larga");
    expect(await dia.evaluate((el) => getComputedStyle(el).textAlign)).toBe("start");
    expect(await fechaLarga.evaluate((el) => getComputedStyle(el).textAlign)).toBe("start");
    const estilo = await dia
      .locator("..")
      .evaluate((el) => {
        const s = getComputedStyle(el);
        return { display: s.display, justify: s.justifyContent };
      });
    expect(estilo.display).toBe("flex");
    expect(estilo.justify).toBe("center");

    // Como en Tareas: «Hoy» entre las flechas vuelve al día actual.
    await page.getByRole("button", { name: "Día anterior" }).click();
    await page.getByRole("button", { name: "Ir a hoy" }).click();
    const hoy = new Date().toLocaleDateString("es", { weekday: "long" });
    await expect(dia).toHaveText(
      hoy.charAt(0).toLocaleUpperCase("es") + hoy.slice(1),
    );
  });

  test("los totales del día salen de los datos (reservas, señas, personas, %, sectores)", async ({ page }) => {
    await mockDashboardApi(page);
    await page.goto("/static/calendar/index.html");

    // KPI 2: total de reservas + llegadas (1 en check-in de 5) + señas.
    await expect(page.getByTestId("total-reservas")).toHaveText("5");
    await expect(page.getByTestId("label-reservas")).toHaveText("Reservas");
    // El denominador excluye la cancelada (artboard: "1 de 4 llegaron").
    await expect(page.getByTestId("llegadas")).toHaveText("1 de 4 llegaron");
    await expect(page.getByText("Señas: $747.042")).toBeVisible();

    // KPI 3: personas y % del aforo configurado (S6) → sólo las vigentes:
    // la cancelada de Camila (8) no ocupa lugar, la reserva sí se lista.
    await expect(page.getByTestId("total-personas")).toHaveText("83");
    await expect(page.getByTestId("label-personas")).toHaveText("personas");
    await expect(page.getByTestId("porcentaje")).toHaveText("69%");
    await expect(page.getByText("de 120 cap.")).toBeVisible();
    await expect(page.getByText("Salón: 43")).toBeVisible();
    await expect(page.getByText("Patio: 0")).toBeVisible();
    await expect(page.getByText("Terraza: 12")).toBeVisible();
    // Los sectores sin gente (y "Sin asignar") siguen en la leyenda (T4).
    await expect(page.getByText("Sin asignar: 28")).toBeVisible();

    // La fila de la cancelada sigue en la lista (atenuada), fuera del aforo
    // y sin acción de llegada: un grupo cancelado no puede llegar.
    await expect(page.getByText("Camila Torres")).toBeVisible();
    await expect(
      page.locator("li", { hasText: "Camila Torres" }).getByRole("button", { name: "Marcar llegada" }),
    ).toHaveCount(0);

    // Fila del día: hora, nombre y ubicación del sector (artboard).
    await expect(page.getByText("Julian Suarez")).toBeVisible();
    await expect(page.getByText("MESA 11")).toBeVisible();
    await expect(page.getByText("Seña $447.042")).toBeVisible();
  });

  test("cada chip de estado muestra la cantidad de reservas del día", async ({ page }) => {
    await mockDashboardApi(page);
    await page.goto("/static/calendar/index.html");

    const tira = page.getByRole("group", { name: "Filtrar por estado" });
    // Datos mockeados del día: confirmada ×2, pendiente ×1, check-in ×1,
    // cancelada ×1 (las canceladas cuentan: su chip existe).
    await expect(tira).toContainText("Pendiente (1)");
    await expect(tira).toContainText("Confirmada (oficial) (2)");
    await expect(tira).toContainText("Check-in (1)");
    await expect(tira).toContainText("Cancelada (1)");

    // "Todas" no lleva número: el total del día ya está en el KPI de arriba.
    await expect(tira.getByRole("button", { name: "Todas" })).toHaveText("Todas");
  });

  test("el selector de estado del drawer muestra la bullet de cada tag", async ({ page }) => {
    await mockDashboardApi(page);
    await page.goto("/static/calendar/index.html");

    // Abrir el drawer desde la fila (el click fuera de la acción edita).
    await filas(page).first().click();

    // Un <select> nativo no puede mostrar bullets: es un combobox propio.
    const combo = page.getByRole("combobox", { name: "Estado" });
    await expect(combo).toBeVisible();
    await expect(combo).toHaveAttribute("aria-expanded", "false");

    await combo.click();
    await expect(combo).toHaveAttribute("aria-expanded", "true");
    // Scopeado al listbox: los <select> nativos que siguen en el drawer
    // (Sector, Ubicación) también exponen sus <option> como role=option.
    const opciones = page.getByRole("listbox", { name: "Estado" }).getByRole("option");
    await expect(opciones).toHaveCount(ESTADOS.length);

    // Cada opción lleva el color de su tag (pendiente #f0a500 primero).
    await expect(opciones.first().locator("i")).toHaveCSS(
      "background-color",
      "rgb(240, 165, 0)",
    );

    // Elegir "Cancelada" cambia el valor del control y su bullet.
    await opciones.nth(3).click();
    await expect(combo).toContainText("Cancelada");
    await expect(combo.locator("i")).toHaveCSS("background-color", "rgb(229, 70, 102)");
    await expect(combo).toHaveAttribute("aria-expanded", "false");
  });

  test("los chips de estado filtran la lista", async ({ page }) => {
    await mockDashboardApi(page);
    await page.goto("/static/calendar/index.html");

    // Al abrir: 5 visibles (Todas).
    await expect(filas(page)).toHaveCount(5);

    await page.getByRole("button", { name: "Cancelada" }).click();
    await expect(filas(page)).toHaveCount(1);
    await expect(page.getByText("Camila Torres")).toBeVisible();
    await expect(page.getByText("Julian Suarez")).toHaveCount(0);

    // Volver a "Todas".
    await page.getByRole("button", { name: "Todas" }).click();
    await expect(filas(page)).toHaveCount(5);
  });

  test("los chips de estado son una tira fija de una línea con scroll", async ({ page }) => {
    await mockDashboardApi(page);
    // Muchos estados: la tira no puede partirse en dos renglones, tiene que
    // scrollear (el pedido del usuario sobre el artboard: "modal fijo como
    // el selector de vistas, con barrita si las opciones se salen").
    await page.route("**/api/estados*", (route) =>
      route.fulfill({
        json: [
          ...ESTADOS,
          ...Array.from({ length: 6 }, (_, i) => ({
            nombre: `Estado ${i + 1}`,
            slug: `estado-${i + 1}`,
            color: "#0ea5e9",
            etiqueta_chatwoot: null,
            envia_recordatorio: false,
          })),
        ],
      }),
    );
    await page.goto("/static/calendar/index.html");

    const tira = page.getByRole("group", { name: "Filtrar por estado" });
    await expect(tira).toBeVisible();

    // Una sola línea: todos los chips comparten la misma coordenada vertical.
    const chips = tira.getByRole("button");
    await expect(chips).toHaveCount(1 + ESTADOS.length + 6); // Todas + 10 estados
    const filas = new Set<number>();
    for (let i = 0; i < (await chips.count()); i++) {
      const caja = await chips.nth(i).boundingBox();
      if (caja) filas.add(Math.round(caja.y));
    }
    expect(filas.size).toBe(1);

    // Las opciones que no entran se arrastran con la barrita propia (los
    // scrollbars nativos son overlay: no se ven ni se pueden agarrar).
    const recorrido = await tira.evaluate((el) => ({
      ancho: el.scrollWidth,
      visible: el.clientWidth,
    }));
    expect(recorrido.ancho).toBeGreaterThan(recorrido.visible);

    const barra = page.getByTestId("barra-estados");
    await expect(barra).toBeVisible();
    const caja = (await barra.boundingBox())!;
    const medio = caja.y + caja.height / 2;
    await page.mouse.move(caja.x + 12, medio);
    await page.mouse.down();
    await page.mouse.move(caja.x + caja.width - 4, medio, { steps: 8 });
    await page.mouse.up();
    expect(await tira.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);

    // Y el último chip, al que se llegó arrastrando, se puede clickear.
    await chips.last().click();
    await expect(chips.last()).toHaveClass(/bg-brand\/10/);
  });

  test.describe("paleta unificada (roles de Chatwoot v4.20.1, tokens.css)", () => {
    // Los roles viven en tokens.css: brand #2781F6 en ambos modos; el
    // teal/ok del artboard es el rol --ok. Los valores derivados con
    // color-mix llegan al computed como oklab(...) sin resolver — se
    // pinea el string que devuelve este Chromium.
    test.use({ colorScheme: "dark" });

    test("usa los roles de marca y ok (no grises propios)", async ({ page }) => {
      await mockDashboardApi(page);
      await page.goto("/static/calendar/index.html");

      // Acento azul: número de personas y barra del título del panel.
      await expect(page.getByTestId("total-personas")).toHaveCSS("color", "rgb(39, 129, 246)");
      await expect(page.getByTestId("acento")).toHaveCSS("background-color", "rgb(39, 129, 246)");

      // Chip activo del filtro: brand-soft/brand-text; chip de señas:
      // ok-surface/ok-text (el teal del artboard, ahora rol --ok).
      const activo = page
        .getByRole("group", { name: "Filtrar por estado" })
        .getByRole("button", { name: "Todas" });
      await expect(activo).toHaveCSS("color", "rgb(126, 182, 255)");
      await expect(page.getByTestId("chip-senas")).toHaveCSS(
        "color",
        "oklab(0.750405 -0.0981976 -0.000512254)",
      );
      await expect(page.getByTestId("chip-senas")).toHaveCSS(
        "border-color",
        "oklab(0.688007 -0.122758 -0.000645339 / 0.35)",
      );

      // "X de Y llegaron" en el ámbar del rol --warning (#FFD60A oscuro).
      await expect(page.getByTestId("llegadas")).toHaveCSS("color", "rgb(255, 214, 10)");

      // "Sin asignar" es teal en la leyenda y la barra (así lo pinta el
      // artboard): es el último dot del KPI de personas.
      const leyenda = page.getByLabel("Cantidad de personas").locator("i");
      await expect(leyenda.last()).toHaveCSS("background-color", "rgb(18, 165, 148)");

      // En la fila el ícono de punto de mapa es gris y el pill dice
      // "Sin asignar" (el artboard también lo muestra, no lo omite).
      // El ícono (SVG, no la <i> de la leyenda) pinta con `color`; se
      // lo busca dentro del pill (la fila ya tiene otros SVG: el reloj
      // de la hora, las siluetas).
      const fila = page.locator("li", { hasText: "Agustina Gomez" });
      await expect(fila.getByText("Sin asignar")).toBeVisible();
      await expect(
        fila.locator("span", { hasText: "Sin asignar" }).locator("svg").first(),
      ).toHaveCSS("color", "rgb(113, 113, 122)");
    });
  });

  test("el select de sector filtra la lista (incluye Sin asignar)", async ({ page }) => {
    await mockDashboardApi(page);
    await page.goto("/static/calendar/index.html");

    // El label del panel es «Filtrar reservas por sector»: distinto del
    // label «Sector» del drawer, así el locator no colisiona con él.
    const sector = page.getByLabel("Filtrar reservas por sector");
    await sector.selectOption({ label: "Salón" });
    await expect(filas(page)).toHaveCount(2);
    await expect(page.getByText("Julian Suarez")).toBeVisible();
    await expect(page.getByText("Camila Torres")).toHaveCount(0);

    await sector.selectOption({ label: "Sin asignar" });
    await expect(filas(page)).toHaveCount(1);
    await expect(page.getByText("Agustina Gomez")).toBeVisible();

    await sector.selectOption({ label: "Todos los sectores" });
    await expect(filas(page)).toHaveCount(5);
  });

  test("el buscador filtra la lista sin acentos y se limpia", async ({ page }) => {
    await mockDashboardApi(page);
    await page.goto("/static/calendar/index.html");

    // "jose" encuentra a "José Ibáñez" (match sin acento, T4).
    await page.getByLabel("Buscar reserva").fill("jose");
    await expect(filas(page)).toHaveCount(1);
    await expect(page.getByText("José Ibáñez")).toBeVisible();

    // Buscar por seña: el placeholder la promete, y se acepta el monto
    // crudo ("300000") y el formateado ("$300.000").
    await page.getByLabel("Buscar reserva").fill("300000");
    await expect(filas(page)).toHaveCount(1);
    await expect(page.getByText("Rocio Carrizo")).toBeVisible();
    await page.getByLabel("Buscar reserva").fill("$447.042");
    await expect(filas(page)).toHaveCount(1);
    await expect(page.getByText("Julian Suarez")).toBeVisible();

    // Buscar por nota (ubicación): "jardin" encuentra la reserva del patio.
    await page.getByLabel("Buscar reserva").fill("jardin");
    await expect(filas(page)).toHaveCount(1);
    await expect(page.getByText("Camila Torres")).toBeVisible();

    // Limpiar con el botón ✕.
    await page.getByRole("button", { name: "Limpiar búsqueda" }).click();
    await expect(filas(page)).toHaveCount(5);
  });

  test("sin estado_llegada no hay acción ni contado de llegadas", async ({ page }) => {
    await mockDashboardApi(page, null);
    await page.goto("/static/calendar/index.html");

    await expect(page.getByRole("button", { name: "Marcar llegada" })).toHaveCount(0);
    await expect(page.getByTestId("llegadas")).toHaveCount(0);
  });

  test("Marcar llegada manda PATCH /api/reservas/{id} con el slug configurado", async ({ page }) => {
    await mockDashboardApi(page);
    const patchUrl: string[] = [];
    const patchBody: string[] = [];
    await page.route("**/api/reservas**", (route, request) => {
      if (request.method() === "PATCH") {
        patchUrl.push(request.url());
        patchBody.push(request.postData() ?? "");
        const body = JSON.parse(request.postData() ?? "{}");
        const id = Number(request.url().match(/reservas\/(\d+)/)?.[1]);
        return route.fulfill({ json: { ...RESERVAS.find((r) => r.id === id), estado: body.estado } });
      }
      return route.fulfill({ json: RESERVAS });
    });
    await page.goto("/static/calendar/index.html");

    // Primera fila (21:00, Julian Suarez): marcar llegada → PATCH.
    const fila = page.locator("li", { hasText: "Julian Suarez" });
    await fila.getByRole("button", { name: "Marcar llegada" }).click();
    await expect(page.getByRole("status")).toContainText("llegada marcada · Julian Suarez");
    expect(patchUrl[0]).toContain("/api/reservas/1");
    expect(JSON.parse(patchBody[0])).toEqual({ estado: "check-in" });

    // La fila queda marcada: el botón pasa a "Llegó" deshabilitado (S5)
    // y el renglón de llegadas sube a "2 de 5".
    await expect(fila.getByRole("button", { name: "Llegó" })).toBeDisabled();
    await expect(page.getByTestId("llegadas")).toHaveText("2 de 4 llegaron");
  });

  test("cambiar a Mes muestra la grilla y FullCalendar ya no tiene botones de vista", async ({ page }) => {
    await mockDashboardApi(page);
    await page.goto("/static/calendar/index.html");

    await page.getByRole("tab", { name: "Mes" }).click();

    // Grilla mensual visible (FullCalendar v7 usa clases hash: la
    // referencia estable son las celdas [data-date]).
    await expect(page.locator(".fc-host")).toBeVisible();
    await expect(page.locator("[data-date]").first()).toBeVisible();

    // S1: dentro del calendario sólo quedan prev / next / Hoy (labels
    // del tema forma) — sin los selects de vista propios de FullCalendar
    // (v7 no expone clases estables del toolbar, así que se busca por
    // texto exacto; los eventos del calendario también son <button>,
    // con nombre largo y emoji, nunca "Mes"/"Semana" a secas).
    await expect(page.locator(".fc-host").getByRole("button", { name: "Mes antes" })).toBeVisible();
    await expect(page.locator(".fc-host").getByRole("button", { name: "Mes siguiente" })).toBeVisible();
    await expect(page.locator(".fc-host").getByRole("button", { name: "Este mes" })).toBeVisible();
    for (const vistaFC of ["Año", "Mes", "Semana", "Día", "Lista"]) {
      await expect(
        page.locator(".fc-host").getByRole("button", { name: vistaFC, exact: true }),
      ).toHaveCount(0);
    }

    // El click en un día libre conserva el alta de reserva (S4): un
    // día SIN eventos — sobre HOY el centro de la celda queda tapado
    // por el evento y abriría edición.
    const parts = HOY.split("-").map(Number);
    const otroDia = new Date(parts[0], parts[1] - 1, parts[2] - 10).toLocaleDateString("sv");
    await page.locator(`[data-date='${otroDia}']`).click();
    await expect(page.getByRole("heading", { name: "Nueva reserva" })).toBeVisible();
  });
});
