import { expect, test, type Page } from "@playwright/test";

/**
 * loscotask (T1): barra de apps — la marca «Losco» pasa al sidebar izquierdo,
 * que alterna entre el panel de Reservas y el nuevo Tareas (S1, L3: las
 * secciones van sin prefijo «Losco»; la marca queda sola en el sidebar).
 *
 * Lo observable que se pina:
 *  - el sidebar muestra la marca «Losco» y las dos apps, con Reservas
 *    activa al abrir (S1);
 *  - al tocar Tareas el header pasa a decir «Tareas», las pestañas de
 *    vistas desaparecen y su panel muestra el estado vacío (S2: por ahora no
 *    hay nada implementado);
 *  - volver a Reservas restaura el Resumen Diario con sus pestañas.
 *
 * El backend no corre: la API se mockea con page.route, igual que en
 * tema.spec.ts / resumen-diario.spec.ts.
 */

async function arrastrarSeparador(page: Page, deltaX: number) {
  const manija = page.getByRole("separator", { name: "Redimensionar barra lateral" });
  const caja = (await manija.boundingBox())!;
  const y = caja.y + caja.height / 2;
  const x = caja.x + caja.width / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + deltaX, y, { steps: 5 });
  await page.mouse.up();
}

async function mockDashboardApi(page: Page, username: string | null = null) {
  await page.route("**/api/estados*", (route) =>
    route.fulfill({ json: [{ estado: "pendiente", label: "Pendiente", color: "#94a3b8" }] }),
  );
  await page.route("**/api/reservas*", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/sectores*", (route) => route.fulfill({ json: [] }));
  if (username !== null) {
    await page.route("**/api/auth/me*", (route) =>
      route.fulfill({ json: { username, is_admin: false } }),
    );
  }
}

test.describe("barra de apps", () => {
  test("abre en Reservas con la marca Losco en el sidebar", async ({ page }) => {
    await mockDashboardApi(page);
    await page.goto("/static/calendar/index.html");

    // El panel de reservas sigue siendo lo primero que se ve (vista inicial).
    await expect(page.getByRole("heading", { name: "Detalles de cada reserva" })).toBeVisible();

    // S1: la marca visible de la página es «Losco», arriba del sidebar
  // (L3): las secciones van sin prefijo («Reservas» y «Tareas»).
    await expect(page.locator("aside").getByText("Losco", { exact: true })).toBeVisible();
    // L2/L3: el header de reservas no repite el nombre de la sección —
    // con el botón del sidebar alcanza; el header arranca con las vistas.
    await expect(page.getByRole("banner")).not.toContainText("Reservas");
    await expect(page.getByRole("banner")).toContainText("Resumen Diario");

    // Reservas activa al abrir; Tareas sin seleccionar.
    const apps = page.getByRole("navigation", { name: "Apps" });
    await expect(apps.getByRole("button", { name: "Reservas" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(apps.getByRole("button", { name: "Tareas" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  test("S7/S10: el sidebar colapsa a iconos, muestra el usuario abajo y recuerda el estado", async ({ page }) => {
    await mockDashboardApi(page, "cuqui");
    await page.goto("/static/calendar/index.html");

    const aside = page.locator("aside");

    // S10: la sección de usuario, abajo del sidebar, muestra el username.
    const user = page.getByTestId("sidebar-user");
    await expect(user).toBeVisible();
    await expect(user).toContainText("cuqui");
    await expect(user).toContainText("c");

    // S15.1: ya no existe botón de chevron para colapsar/expandir — el
    // drag del separador es el único mecanismo.
    await expect(page.getByRole("button", { name: "Colapsar barra lateral" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Expandir barra lateral" })).toHaveCount(0);
    await expect(
      page.locator('[aria-label="Colapsar barra lateral"], [aria-label="Expandir barra lateral"]'),
    ).toHaveCount(0);

    // S7: arrastrar el separador hacia adentro colapsa a la barrita de iconos.
    const anchoAbierto = (await aside.boundingBox())!.width;
    await arrastrarSeparador(page, -180);
    await expect.poll(async () => (await aside.boundingBox())!.width).toBeLessThan(anchoAbierto / 2);
    const anchoColapsado = (await aside.boundingBox())!.width;
    await expect(aside.getByText("Losco", { exact: true })).toBeHidden();
    await expect(aside.getByRole("button", { name: "Tareas" })).toBeVisible();
    await expect(page.getByTestId("sidebar-user")).toBeVisible();

    // S9: al recargar sigue colapsado (configuración persistente).
    await page.reload();
    await expect(page.locator("aside").getByRole("button", { name: "Tareas" })).toBeVisible();
    // Se compara redondeado: el reflow tras recargar puede marcar
    // sub-píxeles (p.ej. 56.64) con el ancho ya estable.
    const anchoTrasRecargar = Math.round((await page.locator("aside").boundingBox())!.width);
    expect(anchoTrasRecargar).toBe(Math.round(anchoColapsado));

    // S7/S15.1: arrastrar el separador hacia afuera, pasado el umbral,
    // expande de nuevo y muestra los textos (no hay botón expandir).
    await arrastrarSeparador(page, anchoAbierto - 56);
    await expect.poll(async () => (await page.locator("aside").boundingBox())!.width).toBe(anchoAbierto);
    await expect(page.locator("aside").getByText("Losco", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Expandir barra lateral" })).toHaveCount(0);
  });

  test("S10: sin sesión, la sección de usuario muestra el fallback", async ({ page }) => {
    await mockDashboardApi(page);
    await page.goto("/static/calendar/index.html");
    await expect(page.getByTestId("sidebar-user")).toContainText("Sin sesión");
  });

  test("S15/S16: el sidebar se arrastra, colapsa a iconos y el engranaje vive junto al usuario", async ({ page }) => {
    await mockDashboardApi(page, "valen");
    await page.goto("/static/calendar/index.html");

    const aside = page.locator("aside");
    const manija = page.getByRole("separator", { name: "Redimensionar barra lateral" });
    const caja = await manija.boundingBox();
    const y = caja!.y + caja!.height / 2;

    // S15: arrastre hacia la izquierda a ~140px → expandido con ese ancho.
    await page.mouse.move(caja!.x + caja!.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(caja!.x + caja!.width / 2 - 84, y, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => Math.round((await aside.boundingBox())!.width)).toBe(140);
    await expect(aside.getByText("Losco", { exact: true })).toBeVisible();

    // S16: el engranaje vive en el pie del sidebar, a la izquierda de la
    // caja de usuario (ya no flota abajo a la izquierda del viewport).
    const gear = aside.getByRole("link", { name: "Configuración" });
    const usuario = page.getByTestId("sidebar-user");
    await expect(gear).toBeVisible();
    await expect(gear).toHaveAttribute("href", "/settings");
    const gearX = (await gear.boundingBox())!.x;
    const usuarioX = (await usuario.boundingBox())!.x;
    expect(gearX).toBeLessThan(usuarioX);

    // Arrastrar por debajo del umbral → colapsa a la barrita de iconos.
    const caja2 = await manija.boundingBox();
    await page.mouse.move(caja2!.x + caja2!.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(caja2!.x + caja2!.width / 2 - 160, y, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => Math.round((await aside.boundingBox())!.width)).toBeLessThan(80);
    await expect(aside.getByText("Losco", { exact: true })).toBeHidden();

    // S9: el ancho y el estado quedan tras recargar.
    await page.reload();
    await expect.poll(async () => Math.round((await page.locator("aside").boundingBox())!.width)).toBeLessThan(80);
  });

  test("Tareas: panel con selector de áreas sin pestañas de reservas, y volver restaura", async ({ page }) => {
    await mockDashboardApi(page, "cuqui");
    await page.goto("/static/calendar/index.html");

    await page.getByRole("button", { name: "Tareas" }).click();

    // S2/T3/S21.2: el header de Tareas ya no repite el título «Tareas»
    // (el sidebar identifica la app); el contenido del panel es lo visible.
    await expect(page.getByRole("banner")).not.toContainText("Tareas");
    await expect(page.getByRole("heading", { name: "Tareas por área" })).toBeVisible();
    await expect(page.locator("[data-area-chip]")).toHaveCount(5);
    await expect(page.getByRole("tab")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Detalles de cada reserva" })).toHaveCount(0);

    // Volver: el Resumen Diario y sus seis pestañas vuelven a estar.
    await page.getByRole("button", { name: "Reservas" }).click();
    await expect(page.getByRole("heading", { name: "Detalles de cada reserva" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Resumen Diario" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
});

test("L12: Editar listado desde Reservas navega a Tareas en modo edición", async ({ page }) => {
  await mockDashboardApi(page, "cuqui");
  await page.route("**/api/auth/me*", (route) =>
    route.fulfill({ json: { username: "cuqui", is_admin: true } }),
  );
  await page.goto("/static/calendar/index.html");

  // Arranca en Reservas; expandir el submenú de Tareas y entrar a editar.
  await expect(page.getByRole("heading", { name: "Detalles de cada reserva" })).toBeVisible();
  // El sub-menú se abre con el chevron del item Tareas.
  const toggle = page.getByTestId("sidebar-tareas-toggle");
  if ((await toggle.getAttribute("aria-expanded")) !== "true") {
    await toggle.click();
  }
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  const editar = page.getByTestId("sidebar-editar-listado");
  await expect(editar).toBeEnabled();
  await editar.click();

  // Navega a la app Tareas CON el modo edición activo.
  await expect(editar).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { name: "Detalles de cada reserva" })).toHaveCount(0);
  // El panel de Tareas está visible (sin mock de /api/tareas el modo
  // edición no muestra affordances: eso lo cubre tareas.spec con API).
  await expect(page.getByText(/Semana \d+/, { exact: false })).toBeVisible();
});

test("L12: con edición activa, desde Reservas un clic en Editar listado vuelve a editar", async ({ page }) => {
  await mockDashboardApi(page, "cuqui");
  await page.route("**/api/auth/me*", (route) =>
    route.fulfill({ json: { username: "cuqui", is_admin: true } }),
  );
  await page.goto("/static/calendar/index.html");

  // Entra a edición en Tareas, luego se va a Reservas.
  const toggle = page.getByTestId("sidebar-tareas-toggle");
  await toggle.click();
  await page.getByTestId("sidebar-editar-listado").click();
  await expect(page.getByTestId("sidebar-editar-listado")).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Reservas", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Detalles de cada reserva" })).toBeVisible();

  // El estado marcado refleja la PANTALLA: en Reservas se ve sin marcar,
  // y un único clic lleva de vuelta a la pantalla de edición.
  const editar = page.getByTestId("sidebar-editar-listado");
  await expect(editar).toHaveAttribute("aria-pressed", "false");
  await editar.click();
  await expect(editar).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { name: "Detalles de cada reserva" })).toHaveCount(0);
  await expect(page.getByText(/Semana \d+/, { exact: false })).toBeVisible();
});
