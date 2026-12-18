import { expect, test, type Page } from "@playwright/test";

/**
 * El panel de gestión de reservas dejó de ser una columna fija del layout:
 * ahora es un drawer superpuesto (overlay desde la derecha, con fondo
 * oscurecido), el mismo patrón del boceto operacional.
 *
 * Lo observable que se pina acá:
 *  - el calendario conserva TODO el ancho (el panel no le roba lugar);
 *  - el drawer entra pegado al borde derecho y a pantalla completa de alto;
 *  - se cierra con Escape y con click en el fondo, y después se puede volver
 *    a abrir (no queda un estado trabado).
 *
 * El backend no corre: se mockea igual que en telefono.spec.ts.
 */

const VIEWPORT = { ancho: 1280, alto: 800 };

const RESERVA = {
  id: 1,
  nombre: "Ana Ruiz",
  telefono: "+5493210987654",
  // Fecha dinámica: el calendario arranca en el mes actual.
  fecha: new Date().toLocaleDateString("sv"),
  hora: "21:00:00",
  personas: 2,
  estado: "pendiente",
  detalles: null,
  enviar_recordatorio: true,
};

async function mockDashboardApi(page: Page, reservas: unknown[] = [RESERVA]) {
  await page.route("**/api/estados*", (route) =>
    route.fulfill({ json: [{ estado: "pendiente", label: "Pendiente", color: "#94a3b8" }] }),
  );
  await page.route("**/api/reservas*", (route) => route.fulfill({ json: reservas }));
}

test("dashboard: el drawer se superpone sin robarle ancho al calendario", async ({ page }) => {
  await mockDashboardApi(page);
  await page.goto("/static/calendar/index.html");
  // resumen-diario (T5): la vista inicial es Resumen Diario (S3); lo
  // que se mide acá es la columna del calendario → navegar a Mes.
  await page.getByRole("tab", { name: "Mes" }).click();

  // La columna del calendario, antes de abrir nada.
  const columna = page.locator("main > div").first();
  await expect(columna).toBeVisible();
  const anchoCerrado = (await columna.boundingBox())!.width;

  await page.getByText("Ana Ruiz").first().click();
  const drawer = page.getByRole("dialog");
  await expect(drawer).toBeVisible();

  // Overlay: posición fija, pegado al borde derecho, alto completo.
  // Se espera el final de la animación (200 ms) antes de medir.
  await expect(drawer).toHaveCSS("position", "fixed");
  await expect
    .poll(async () => {
      const b = (await drawer.boundingBox())!;
      return { x: b.x, w: b.width, y: b.y, h: b.height };
    })
    .toEqual({ x: VIEWPORT.ancho - 430, w: 430, y: 0, h: VIEWPORT.alto });

  // El fondo oscurecido cubre el viewport y es clickeable.
  const fondo = page.getByTestId("drawer-backdrop");
  await expect(fondo).toHaveCSS("opacity", "1");
  const cajaFondo = (await fondo.boundingBox())!;
  expect(Math.round(cajaFondo.width)).toBe(VIEWPORT.ancho);
  expect(Math.round(cajaFondo.height)).toBe(VIEWPORT.alto);

  // Y lo importante: el calendario sigue midiendo lo mismo.
  const anchoAbierto = (await columna.boundingBox())!.width;
  expect(anchoAbierto).toBe(anchoCerrado);
  // loscotask T1: el ancho completo del viewport ahora lo reparten la
  // barra de apps + el panel: lo que mide el calendario es el viewport
  // menos el sidebar, con o sin drawer abierto.
  const barra = (await page.locator("aside").boundingBox())!.width;
  expect(Math.round(anchoAbierto + barra)).toBe(VIEWPORT.ancho);
});

test("dashboard: Escape y click en el fondo cierran el drawer", async ({ page }) => {
  await mockDashboardApi(page);
  await page.goto("/static/calendar/index.html");
  // resumen-diario (T5): la vista inicial es Resumen Diario (S3); la
  // reapertura por click en un día vive en el calendario → navegar a Mes.
  await page.getByRole("tab", { name: "Mes" }).click();

  const drawer = page.getByRole("dialog");
  const fondo = page.getByTestId("drawer-backdrop");

  await page.getByText("Ana Ruiz").first().click();
  await expect(drawer).toBeVisible();

  // Escape: el drawer sale de escena y el fondo deja de interceptar clicks.
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await expect(drawer).not.toBeInViewport();
  await expect(fondo).toHaveCSS("opacity", "0");

  // Se puede volver a abrir: no quedó un estado trabado.
  await page.locator(`[data-date='${RESERVA.fecha}']`).first().click();
  await expect(drawer).toBeVisible();

  // Click en el fondo (lejos del drawer) lo cierra.
  await fondo.click({ position: { x: 20, y: 400 } });
  await expect(drawer).toHaveCount(0);
  await expect(fondo).toHaveCSS("opacity", "0");
});

test("dashboard: el drawer abre con los detalles completos, sin scroll interno", async ({ page }) => {
  // El textarea crece con el contenido (autoGrow). El drawer está montado
  // siempre, así que el alto tiene que recalcularse al cargar una reserva:
  // si no, una nota larga queda cortada en una sola línea.
  const detalles =
    "EN CASO DE LLUVIA RESERVAR PLANTA ALTA COMPLETA. Cumple de 15, llevar torta y decoración propia. Mesa cerca de la ventana y sin música fuerte.";
  await mockDashboardApi(page, [{ ...RESERVA, detalles }]);

  await page.goto("/static/calendar/index.html");
  await page.getByText("Ana Ruiz").first().click();

  const area = page.locator("textarea");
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

test("dashboard: Detalles / Notas Operativas crece al escribir", async ({ page }) => {
  // El campo de notas del boceto arranca con 3 renglones y se expande con el
  // contenido: acá se pina el rótulo exacto y que el alto crezca al tipear.
  await mockDashboardApi(page);
  await page.goto("/static/calendar/index.html");
  await page.getByText("Ana Ruiz").first().click();

  const area = page.getByLabel("Detalles / Notas Operativas");
  await expect(area).toBeVisible();
  const alto = () => area.evaluate((el: HTMLTextAreaElement) => el.clientHeight);
  const inicial = await alto();

  await area.click();
  // Seis renglones: con 3 de base el crecimiento es inequívoco (+60 px aprox).
  await area.pressSequentially(
    "lluvia: planta alta\ncumple de 15\ntorta propia\nsin parlante\nllega 21:30\nmesa junto a ventana",
  );

  await expect.poll(alto).toBeGreaterThan(inicial + 40);
});
