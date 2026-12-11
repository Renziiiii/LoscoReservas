import { expect, test, type Page } from "@playwright/test";

/**
 * Smoke tests del input de teléfono (InputTelefono.svelte, intl-tel-input)
 * contra el BUILD compilado servido por `vite preview`. El backend FastAPI
 * NO corre: cada API que el frontend llama se mockea acá con page.route.
 *
 * Lo observable que se pina: el dial code separado ("+54") al lado de la
 * bandera, el selector de países, y que el POST que viaja al backend lleve
 * E.164 completo — el contrato real con app/schemas.py.
 *
 * OJO: FullCalendar v7 NO emite clases fc-* estructurales (las minifica);
 * los selectores estables son los atributos data-date/data-time y el
 * contenido textual de los eventos.
 */

const RESERVA = {
  id: 1,
  nombre: "Ana Ruiz",
  telefono: "+5493210987654",
  // Fecha dinámica: el calendario arranca en el mes actual, una fecha
  // fija en el pasado no renderiza su celda/evento.
  fecha: new Date().toLocaleDateString("sv"),
  hora: "21:00:00",
  personas: 2,
  estado: "pendiente",
  detalles: null,
  enviar_recordatorio: true,
};

/** Mockea las APIs del dashboard: estados configurables + lista vacía. */
async function mockDashboardApi(page: Page) {
  await page.route("**/api/estados*", (route) =>
    route.fulfill({ json: [{ estado: "pendiente", label: "Pendiente", color: "#94a3b8" }] }),
  );
  await page.route("**/api/reservas*", (route) => route.fulfill({ json: [] }));
}

test("dashboard: widget con +54 fijo y el POST lleva E.164", async ({ page }) => {
  await mockDashboardApi(page);

  let bodyTelefono: string | undefined;
  await page.route("**/api/reservas", async (route) => {
    if (route.request().method() === "POST") {
      bodyTelefono = route.request().postDataJSON().telefono;
      return route.fulfill({ json: { ...RESERVA, nombre: "Test" } });
    }
    return route.fulfill({ json: [] });
  });

  await page.goto("/static/calendar/index.html");
  // El panel "Nueva reserva" se abre con un click en un día del mes. La
  // vista inicial es Resumen Diario (resumen-diario S3): navegar a Mes.
  await page.getByRole("tab", { name: "Mes" }).click();
  await page.locator(`[data-date='${RESERVA.fecha}']`).click();
  // El título del panel (el botón "+ Nueva reserva" también matchea el texto).
  await expect(page.getByRole("heading", { name: "Nueva reserva" })).toBeVisible();

  // El dial code "+54" queda fijo al lado de la bandera (estilo Chatwoot).
  const widget = page.locator(".iti");
  await expect(widget).toBeVisible();
  await expect(widget.locator(".iti__selected-dial-code")).toHaveText("+54");

  // Tipear sólo el número nacional: nadie escribe el 54.
  const input = widget.locator(".iti__tel-input");
  await input.click();
  await input.pressSequentially("93210987654");
  await input.blur();

  // El nombre es requerido: sin él el submit nativo no dispara el POST.
  await page.getByLabel("Nombre").fill("Test");

  // Guardar: el POST al backend debe llevar el E.164 completo.
  await page.getByRole("button", { name: "Crear reserva" }).click();
  expect(bodyTelefono).toBe("+5493210987654");
});

test("dashboard: el selector de países cambia el dial code", async ({ page }) => {
  await mockDashboardApi(page);
  await page.goto("/static/calendar/index.html");
  // La vista inicial es Resumen Diario (resumen-diario S3): navegar a
  // Mes para llegar al calendario.
  await page.getByRole("tab", { name: "Mes" }).click();
  await page.locator(`[data-date='${RESERVA.fecha}']`).click();

  const widget = page.locator(".iti");
  // Banderita abre el dropdown con buscador; buscar Brasil y elegirlo.
  await widget.locator(".iti__selected-country").click();
  await widget.locator(".iti__search-input").fill("brazil");
  await page.getByRole("option", { name: /Brazil/ }).click();
  await expect(widget.locator(".iti__selected-dial-code")).toHaveText("+55");
});

test("iframe: contacto sin teléfono muestra el hint y permite anotarlo", async ({ page }) => {
  await page.route("**/iframe/estados.json*", (route) =>
    route.fulfill({ json: [{ estado: "pendiente", label: "Pendiente", color: "#94a3b8" }] }),
  );
  await page.route("**/iframe/reservas.json*", (route) => route.fulfill({ json: [] }));

  await page.goto("/static/calendar/iframe.html?key=test");
  // Chatwoot publica el contacto del chat abierto vía postMessage.
  await page.evaluate(() =>
    window.postMessage(
      { event: "appContext", data: { contact: { id: 7, name: "Nico", phone_number: "" } } },
      "*",
    ),
  );
  // El iframe abre en vista MES (L70): el click en la celda del día abre
  // el panel igual que el slot horario de la vista semana.
  const hoy = new Date().toLocaleDateString("sv");
  await page.locator(`[data-date='${hoy}']`).first().click({ force: true });
  // El título del panel (el botón "+ Nueva reserva" también matchea el texto).
  await expect(page.getByRole("heading", { name: "Nueva reserva" })).toBeVisible();
  await expect(page.getByText("El contacto no tiene teléfono en Chatwoot")).toBeVisible();

  const widget = page.locator(".iti");
  await expect(widget.locator(".iti__selected-dial-code")).toHaveText("+54");
  const input = widget.locator(".iti__tel-input");
  await input.click();
  await input.pressSequentially("93210987654");
  // El widget formatea en formato nacional argentino mientras se tipea.
  await expect(input).toHaveValue(/9\s?321\s?098-?7654/);
});

test("iframe: contacto sin teléfono igual carga las reservas del bar", async ({ page }) => {
  // Contactos de Instagram llegan sin phone_number: el calendario tiene
  // que pedir TODAS las reservas (todas=1) sin tel, no quedar vacío.
  let urlDeReservas = "";
  await page.route("**/iframe/estados.json*", (route) =>
    route.fulfill({ json: [{ estado: "pendiente", label: "Pendiente", color: "#94a3b8" }] }),
  );
  await page.route("**/iframe/reservas.json*", (route) => {
    urlDeReservas = route.request().url();
    return route.fulfill({ json: [RESERVA] });
  });

  await page.goto("/static/calendar/iframe.html?key=test");
  await page.evaluate(() =>
    window.postMessage(
      { event: "appContext", data: { contact: { id: 7, name: "Nico", phone_number: "" } } },
      "*",
    ),
  );

  // La reserva (de otro contacto) se ve en el calendario igual.
  await expect(page.getByText("Ana Ruiz").first()).toBeVisible();
  expect(urlDeReservas).toContain("todas=1");
  // Además, ningún evento se marca como "propio" (sin teléfono no hay
  // match): ni ring azul ni color pleno.
  await expect(page.locator(".ring-2")).toHaveCount(0);
});

test("iframe: contacto con teléfono pre-carga E.164 y bandera AR", async ({ page }) => {
  await page.route("**/iframe/estados.json*", (route) =>
    route.fulfill({ json: [{ estado: "pendiente", label: "Pendiente", color: "#94a3b8" }] }),
  );
  await page.route("**/iframe/reservas.json*", (route) => route.fulfill({ json: [RESERVA] }));

  await page.goto("/static/calendar/iframe.html?key=test");
  await page.evaluate(() =>
    window.postMessage(
      { event: "appContext", data: { contact: { id: 7, name: "Ana", phone_number: "+5493210987654" } } },
      "*",
    ),
  );
  // La reserva del contacto aparece como evento; click lo abre en edición.
  const evento = page.getByText("Ana Ruiz").first();
  await expect(evento).toBeVisible();
  await evento.click();
  await expect(
    page.getByRole("heading").filter({ hasText: /Nueva reserva|Reserva Nº/ }),
  ).toBeVisible();

  const widget = page.locator(".iti");
  await expect(widget.locator(".iti__selected-dial-code")).toHaveText("+54");
  await expect(widget.locator(".iti__tel-input")).not.toBeEmpty();
});

test("dashboard: screenshots claro y oscuro del panel con el widget", async ({ page }) => {
  await mockDashboardApi(page);
  await page.goto("/static/calendar/index.html");
  // La vista inicial es Resumen Diario (resumen-diario S3): navegar a
  // Mes para abrir el alta desde el calendario.
  await page.getByRole("tab", { name: "Mes" }).click();
  await page.locator(`[data-date='${RESERVA.fecha}']`).click();
  await expect(page.locator(".iti")).toBeVisible();
  // El drawer entra con una transición de 200 ms: esperar a que termine
  // antes de capturar, si no la foto sale a mitad de camino.
  await page.waitForFunction(() => {
    const drawer = document.querySelector('[role="dialog"]');
    return !!drawer && drawer.getBoundingClientRect().right <= window.innerWidth + 0.5;
  });
  await page.screenshot({ path: "e2e/artifacts/panel-claro.png" });

  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await page.waitForTimeout(300);
  await page.screenshot({ path: "e2e/artifacts/panel-oscuro.png" });
});

test("dashboard: editar permite cambiar el teléfono (PATCH con E.164)", async ({ page }) => {
  await page.route("**/api/estados*", (route) =>
    route.fulfill({ json: [{ estado: "pendiente", label: "Pendiente", color: "#94a3b8" }] }),
  );
  await page.route("**/api/reservas*", (route) => route.fulfill({ json: [RESERVA] }));

  let patchTelefono: string | undefined;
  await page.route("**/api/reservas/1", async (route) => {
    if (route.request().method() === "PATCH") {
      patchTelefono = route.request().postDataJSON().telefono;
      return route.fulfill({ json: RESERVA });
    }
    return route.fulfill({ json: RESERVA });
  });

  await page.goto("/static/calendar/index.html");
  // La reserva existente aparece como evento; click la abre en edición.
  const evento = page.getByText("Ana Ruiz").first();
  await expect(evento).toBeVisible();
  await evento.click();
  await expect(page.getByText("Reserva Nº 1")).toBeVisible();

  const input = page.locator(".iti__tel-input");
  await expect(input).toBeEnabled(); // ← hoy falla: está disabled

  // Cambiar el teléfono: limpiar y escribir otro número nacional.
  await input.fill("");
  await input.pressSequentially("91155550000");

  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  expect(patchTelefono).toBe("+5491155550000");
});

test("dashboard: el foco abraza la caja del widget como en los demas inputs", async ({ page }) => {
  await mockDashboardApi(page);
  await page.goto("/static/calendar/index.html");
  // La vista inicial es Resumen Diario (resumen-diario S3): navegar a
  // Mes para abrir el alta desde el calendario.
  await page.getByRole("tab", { name: "Mes" }).click();
  await page.locator(`[data-date='${RESERVA.fecha}']`).click();
  await page.locator(".iti").waitFor();

  await page.locator(".iti__tel-input").focus();
  const tel = await page.evaluate(() => {
    const iti = document.querySelector(".iti")!;
    const s = getComputedStyle(iti);
    // El anillo debe estar en la caja .iti (la que dibuja el borde).
    return { outline: s.outlineStyle, offset: s.outlineOffset, color: s.outlineColor };
  });
  expect(tel.outline).not.toBe("none"); // RED: hoy el outline está en el input interno

  // Y el input interno no debe duplicarlo.
  const interno = await page.evaluate(() => {
    const s = getComputedStyle(document.querySelector(".iti__tel-input")!);
    return s.outlineStyle;
  });
  expect(interno).toBe("none");
});

test("dashboard: clic en el titulo Telefono NO abre el selector de paises", async ({ page }) => {
  await mockDashboardApi(page);
  await page.goto("/static/calendar/index.html");
  // La vista inicial es Resumen Diario (resumen-diario S3): navegar a
  // Mes para abrir el alta desde el calendario.
  await page.getByRole("tab", { name: "Mes" }).click();
  await page.locator(`[data-date='${RESERVA.fecha}']`).click();
  await page.locator(".iti").waitFor();

  // Click en el texto del titulo: el dropdown NO debe abrirse —
  // abre SOLO con clic en el selector de paises (la banderita).
  await page.getByText(/^Teléfono$/).click();
  await page.waitForTimeout(300);
  const expandido = await page.locator(".iti__selected-country").getAttribute("aria-expanded");
  expect(expandido).toBe("false");

  // Y el clic en la banderita SI lo abre.
  await page.locator(".iti__selected-country").click();
  await expect(page.locator(".iti__selected-country")).toHaveAttribute("aria-expanded", "true");
});
