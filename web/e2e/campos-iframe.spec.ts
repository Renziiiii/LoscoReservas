import { expect, test, type Page } from "@playwright/test";

/**
 * T9 (sector-ubicacion, S8/S9/S10/S12): campos "Seña abonada ($)" y
 * "Motivo" en el panel del iframe de Chatwoot (IframeCalendario.svelte),
 * mismos criterios que el drawer del dashboard (campos.spec.ts).
 *
 * Lo observable que se pina:
 *  - crear con seña y motivo los manda en el body del POST;
 *  - editar una reserva existente los precarga en el draft y el PATCH
 *    los conserva;
 *  - dejarlos vacíos manda `null` (nunca "") para que el backend guarde
 *    NULL.
 *
 * El backend no corre: se mockea igual que en iframe-panel.spec.ts.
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
  sena_abonada: null,
  motivo: null,
};

async function mockIframeApi(page: Page, reservas: unknown[] = []) {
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
  await page.route("**/iframe/reservas.json*", (route) => route.fulfill({ json: reservas }));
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

test("iframe: crear reserva manda sena_abonada y motivo en el body del POST", async ({
  page,
}) => {
  await mockIframeApi(page);

  let cuerpoPost: Record<string, unknown> | undefined;
  await page.route("**/iframe/reservas.json*", async (route) => {
    if (route.request().method() === "POST") {
      cuerpoPost = route.request().postDataJSON();
      return route.fulfill({ json: { ...RESERVA, nombre: "Test Seña" } });
    }
    return route.fulfill({ json: [] });
  });

  await page.goto("/static/calendar/iframe.html?key=test");
  await enviarAppContext(page);
  await page.getByRole("button", { name: "+ Nueva reserva" }).click();
  const panel = page.getByRole("dialog");
  await expect(panel).toBeVisible();

  await panel.getByLabel("Seña abonada ($)").fill("200");
  await panel.getByLabel("Motivo").fill("Cumple");
  await panel.getByRole("button", { name: "Crear reserva" }).click();

  await expect(page.getByText("reserva creada")).toBeVisible();
  expect(cuerpoPost?.sena_abonada).toBe(200);
  expect(cuerpoPost?.motivo).toBe("Cumple");
});

test("iframe: editar una reserva existente precarga seña y motivo y los conserva en el PATCH", async ({
  page,
}) => {
  await mockIframeApi(page, [{ ...RESERVA, sena_abonada: 500, motivo: "Despedida" }]);

  let cuerpoPatch: Record<string, unknown> | undefined;
  await page.route("**/iframe/reservas/1.json*", async (route) => {
    if (route.request().method() === "PATCH") {
      cuerpoPatch = route.request().postDataJSON();
      return route.fulfill({ json: { ...RESERVA, sena_abonada: 500, motivo: "Despedida" } });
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

  // El draft trae la seña y el motivo guardados en la reserva.
  const panel = page.getByRole("dialog");
  await expect(panel.getByLabel("Seña abonada ($)")).toHaveValue("500");
  await expect(panel.getByLabel("Motivo")).toHaveValue("Despedida");

  // Guardar sin tocar nada conserva los dos valores.
  await panel.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.getByText("reserva guardada")).toBeVisible();
  expect(cuerpoPatch?.sena_abonada).toBe(500);
  expect(cuerpoPatch?.motivo).toBe("Despedida");
});

test("iframe: seña y motivo vacíos viajan como null en el POST (nunca \"\")", async ({
  page,
}) => {
  await mockIframeApi(page);

  let cuerpoPost: Record<string, unknown> | undefined;
  await page.route("**/iframe/reservas.json*", async (route) => {
    if (route.request().method() === "POST") {
      cuerpoPost = route.request().postDataJSON();
      return route.fulfill({ json: { ...RESERVA, nombre: "Test Vacío" } });
    }
    return route.fulfill({ json: [] });
  });

  await page.goto("/static/calendar/iframe.html?key=test");
  await enviarAppContext(page);
  await page.getByRole("button", { name: "+ Nueva reserva" }).click();
  const panel = page.getByRole("dialog");
  await expect(panel).toBeVisible();

  await panel.getByLabel("Nombre").fill("Test Vacío");
  await panel.getByRole("button", { name: "Crear reserva" }).click();

  await expect(page.getByText("reserva creada")).toBeVisible();
  // Vacío = sin seña / sin motivo: `null`, nunca "" (el backend guarda NULL).
  expect(cuerpoPost?.sena_abonada).toBe(null);
  expect(cuerpoPost?.motivo).toBe(null);
});
