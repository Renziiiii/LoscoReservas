import { expect, test, type Page } from "@playwright/test";

/**
 * T5 (sector-ubicacion, S5): el panel de reserva del iframe de Chatwoot
 * deja de ser una tarjeta inline arriba del calendario y pasa a ser un
 * drawer superpuesto, mismo patrón del dashboard (App.svelte): fondo
 * oscurecido, panel pegado a la derecha, cerrado queda `inert` +
 * `aria-hidden` (siempre montado, corrido con transform), y se cierra con
 * Escape, click en el fondo y el botón Cerrar.
 *
 * Lo observable que se pina acá:
 *  - el calendario conserva TODO el ancho (el panel no le roba lugar);
 *  - el panel entra pegado al borde derecho y a pantalla completa de alto;
 *  - se cierra con Escape, click en el fondo y Cerrar, y después se puede
 *    volver a abrir (no queda un estado trabado);
 *  - una nota larga se ve entera (autoGrow con el panel siempre montado).
 *
 * El backend no corre: se mockea igual que en telefono.spec.ts.
 *
 * OJO (lección del feature): Tailwind 4 anima con la propiedad `translate`
 * (no `transform`), así que la posición se espera con getBoundingClientRect
 * (page.waitForFunction), no midiendo apenas se abre.
 */

const RESERVA = {
  id: 1,
  nombre: "Ana Ruiz",
  telefono: "+5493210987654",
  // Fecha dinámica: el calendario arranca en el mes actual.
  fecha: new Date().toLocaleDateString("sv"),
  hora: "21:00",
  personas: 2,
  estado: "pendiente",
  detalles: null,
  enviar_recordatorio: true,
  sector: null,
  ubicacion: null,
};

async function mockIframeApi(page: Page, reservas: unknown[] = [RESERVA]) {
  await page.route("**/iframe/estados.json*", (route) =>
    route.fulfill({
      json: [
        {
          nombre: "Pendiente",
          slug: "pendiente",
          etiqueta_chatwoot: null,
          color: "#94a3b8",
          envia_recordatorio: true,
        },
      ],
    }),
  );
  await page.route("**/iframe/reservas.json*", (route) =>
    route.fulfill({ json: reservas }),
  );
}

async function enviarAppContext(page: Page, telefono = "+5493210987654") {
  // Chatwoot publica el contacto del chat abierto vía postMessage.
  await page.evaluate((tel) =>
    window.postMessage(
      { event: "appContext", data: { contact: { id: 7, name: "Nico", phone_number: tel } } },
      "*",
    ),
    telefono,
  );
}

// --- T4 (sector-ubicacion): selects Sector → Ubicación del panel del
// iframe, alimentados por GET /iframe/sectores.json, misma semántica que
// el dashboard (sectores.spec.ts). ---

const SECTORES = [
  {
    id: 1,
    nombre: "Salón",
    slug: "salon",
    orden: 0,
    ubicaciones: [
      { id: 1, sector_slug: "salon", nombre: "Ventana", slug: "ventana", orden: 0 },
      { id: 2, sector_slug: "salon", nombre: "Barra", slug: "barra", orden: 1 },
    ],
  },
  {
    id: 2,
    nombre: "Patio",
    slug: "patio",
    orden: 1,
    ubicaciones: [{ id: 3, sector_slug: "patio", nombre: "Jardín", slug: "jardin", orden: 0 }],
  },
];

async function mockSectores(page: Page) {
  await page.route("**/iframe/sectores.json*", (route) =>
    route.fulfill({ json: SECTORES }),
  );
}

/** Espera el final de la animación de entrada (200 ms) antes de medir. */
async function esperarPanelAsentado(page: Page) {
  await page.waitForFunction(() => {
    const panel = document.querySelector('[role="dialog"]');
    return !!panel && panel.getBoundingClientRect().right <= window.innerWidth + 0.5;
  });
}

test("iframe: el panel se superpone pegado a la derecha sin robarle ancho al calendario", async ({
  page,
}) => {
  await mockIframeApi(page);
  await page.goto("/static/calendar/iframe.html?key=test");
  await enviarAppContext(page);

  const calendario = page.locator(".fc-host");
  await expect(calendario).toBeVisible();
  const anchoCerrado = (await calendario.boundingBox())!.width;

  await page.getByRole("button", { name: "+ Nueva reserva" }).click();
  const panel = page.getByRole("dialog");
  await expect(panel).toBeVisible();
  await esperarPanelAsentado(page);

  // Overlay: posición fija, pegado al borde derecho, alto completo.
  const caja = await page
    .waitForFunction(() => {
      const panel = document.querySelector('[role="dialog"]')!;
      const b = panel.getBoundingClientRect();
      return { x: b.x, w: b.width, y: b.y, h: b.height, inner: window.innerWidth };
    })
    .then((h) => h.jsonValue());
  expect(caja.x + caja.w).toBeCloseTo(caja.inner, 0);
  expect(caja.y).toBe(0);
  expect(caja.h).toBe(800); // alto completo del iframe (viewport del test)

  // El fondo oscurecido cubre el viewport.
  const fondo = page.getByTestId("drawer-backdrop");
  await expect(fondo).toHaveCSS("opacity", "1");

  // Y lo importante: el calendario sigue midiendo lo mismo.
  const anchoAbierto = (await calendario.boundingBox())!.width;
  expect(anchoAbierto).toBe(anchoCerrado);
});

test("iframe: Escape, el click en el fondo y Cerrar cierran el panel", async ({ page }) => {
  await mockIframeApi(page);
  await page.goto("/static/calendar/iframe.html?key=test");
  await enviarAppContext(page);

  const panel = page.getByRole("dialog");
  const fondo = page.getByTestId("drawer-backdrop");
  const abrir = page.getByRole("button", { name: "+ Nueva reserva" });

  await abrir.click();
  await expect(panel).toBeVisible();

  // Escape: cerrado queda fuera del árbol de accesibilidad (aria-hidden)
  // y el fondo deja de interceptar clicks.
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(fondo).toHaveCSS("opacity", "0");

  // Se puede volver a abrir: no quedó un estado trabado.
  await abrir.click();
  await expect(panel).toBeVisible();

  // Cerrar con el botón.
  await panel.getByRole("button", { name: "Cerrar" }).click();
  await expect(panel).toHaveCount(0);

  // Click en el fondo (lejos del panel) también lo cierra.
  await abrir.click();
  await expect(panel).toBeVisible();
  await fondo.click({ position: { x: 20, y: 400 } });
  await expect(panel).toHaveCount(0);
  await expect(fondo).toHaveCSS("opacity", "0");
});

test("iframe: una nota larga se ve entera en el panel siempre montado", async ({ page }) => {
  // El panel ya no se desmonta: el textarea con alto automático tiene que
  // recalcular su alto al cargar la reserva (autoGrow con el valor como
  // parámetro de la acción), si no la nota queda cortada en una línea.
  const detalles =
    "EN CASO DE LLUVIA RESERVAR PLANTA ALTA COMPLETA. Cumple de 15, llevar torta y decoración propia. Mesa cerca de la ventana y sin música fuerte.";
  await mockIframeApi(page, [{ ...RESERVA, detalles }]);
  await page.goto("/static/calendar/iframe.html?key=test");
  await enviarAppContext(page);

  await page.getByText("Ana Ruiz").first().click();
  await expect(page.getByRole("dialog")).toBeVisible();

  const area = page.locator('[role="dialog"] textarea');
  await expect(area).toHaveValue(detalles);
  const medidas = () =>
    area.evaluate((el: HTMLTextAreaElement) => ({
      alto: el.clientHeight,
      desborde: el.scrollHeight - el.clientHeight,
    }));

  await expect.poll(async () => (await medidas()).desborde).toBeLessThanOrEqual(1);
  const { alto } = await medidas();
  expect(alto).toBeGreaterThan(40); // más de una línea: el texto se ve entero
});

test("iframe: Ubicación está deshabilitada sin sector y se filtra por el sector elegido", async ({
  page,
}) => {
  await mockIframeApi(page);
  await mockSectores(page);
  await page.goto("/static/calendar/iframe.html?key=test");
  await enviarAppContext(page);

  await page.getByRole("button", { name: "+ Nueva reserva" }).click();
  const panel = page.getByRole("dialog");
  await expect(panel).toBeVisible();

  const sector = panel.getByLabel("Sector");
  const ubicacion = panel.getByLabel("Ubicación");

  // Sin sector: el select de ubicación no se puede usar.
  await expect(ubicacion).toBeDisabled();

  // Elegir "Salón" habilita y muestra SOLO las ubicaciones de ese sector.
  await sector.selectOption({ label: "Salón" });
  await expect(ubicacion).toBeEnabled();
  await expect(ubicacion.locator("option")).toHaveText([
    "Sin asignar",
    "Ventana",
    "Barra",
  ]);

  // Cambiar a "Patio": sólo la ubicación de ese sector.
  await sector.selectOption({ label: "Patio" });
  await expect(ubicacion.locator("option")).toHaveText(["Sin asignar", "Jardín"]);
});

test("iframe: crear reserva manda el par sector/ubicacion en el body del POST", async ({
  page,
}) => {
  await mockIframeApi(page);
  await mockSectores(page);

  let cuerpoPost: Record<string, unknown> | undefined;
  await page.route("**/iframe/reservas.json*", async (route) => {
    if (route.request().method() === "POST") {
      cuerpoPost = route.request().postDataJSON();
      return route.fulfill({ json: { ...RESERVA, nombre: "Test Sector" } });
    }
    return route.fulfill({ json: [] });
  });

  await page.goto("/static/calendar/iframe.html?key=test");
  await enviarAppContext(page);
  await page.getByRole("button", { name: "+ Nueva reserva" }).click();

  const panel = page.getByRole("dialog");
  await panel.getByLabel("Sector").selectOption({ label: "Salón" });
  await panel.getByLabel("Ubicación").selectOption({ label: "Ventana" });
  await panel.getByRole("button", { name: "Crear reserva" }).click();

  await expect(page.getByText("reserva creada")).toBeVisible();
  expect(cuerpoPost?.sector).toBe("salon");
  expect(cuerpoPost?.ubicacion).toBe("ventana");
  // "Sin asignar" viaja como `null`, nunca "".
  expect(cuerpoPost?.sector).not.toBe("");
});

test("iframe: cambiar de sector limpia la ubicación y sin sector manda null y null", async ({
  page,
}) => {
  await mockIframeApi(page);
  await mockSectores(page);

  let cuerpoPost: Record<string, unknown> | undefined;
  await page.route("**/iframe/reservas.json*", async (route) => {
    if (route.request().method() === "POST") {
      cuerpoPost = route.request().postDataJSON();
      return route.fulfill({ json: { ...RESERVA, nombre: "Test Reset" } });
    }
    return route.fulfill({ json: [] });
  });

  await page.goto("/static/calendar/iframe.html?key=test");
  await enviarAppContext(page);
  await page.getByRole("button", { name: "+ Nueva reserva" }).click();

  const panel = page.getByRole("dialog");
  const sector = panel.getByLabel("Sector");
  const ubicacion = panel.getByLabel("Ubicación");

  // Salón → Ventana, y después salto a Patio: "Ventana" no puede sobrevivir.
  await sector.selectOption({ label: "Salón" });
  await ubicacion.selectOption({ label: "Ventana" });
  await sector.selectOption({ label: "Patio" });
  await expect(ubicacion).toHaveValue("");

  await panel.getByRole("button", { name: "Crear reserva" }).click();
  await expect(page.getByText("reserva creada")).toBeVisible();
  expect(cuerpoPost?.sector).toBe("patio");
  expect(cuerpoPost?.ubicacion).toBe(null);
});

test("iframe: editar una reserva existente carga su sector y ubicación y el PATCH conserva el par", async ({
  page,
}) => {
  await mockIframeApi(page, [{ ...RESERVA, sector: "salon", ubicacion: "barra" }]);
  await mockSectores(page);

  let cuerpoPatch: Record<string, unknown> | undefined;
  await page.route("**/iframe/reservas/1.json*", async (route) => {
    if (route.request().method() === "PATCH") {
      cuerpoPatch = route.request().postDataJSON();
      return route.fulfill({ json: { ...RESERVA, sector: "salon", ubicacion: "barra" } });
    }
    return route.fulfill({ json: RESERVA });
  });

  await page.goto("/static/calendar/iframe.html?key=test");
  await enviarAppContext(page);

  // La reserva del contacto aparece como evento; click la abre en edición.
  const evento = page.getByText("Ana Ruiz").first();
  await expect(evento).toBeVisible();
  await evento.click();
  await expect(page.getByRole("dialog")).toBeVisible();

  // El draft trae el par guardado en la reserva.
  const panel = page.getByRole("dialog");
  await expect(panel.getByLabel("Sector")).toHaveValue("salon");
  await expect(panel.getByLabel("Ubicación")).toHaveValue("barra");

  // Guardar sin tocar nada conserva el par.
  await panel.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.getByText("reserva guardada")).toBeVisible();
  expect(cuerpoPatch?.sector).toBe("salon");
  expect(cuerpoPatch?.ubicacion).toBe("barra");
});
