import { expect, test, type Page } from "@playwright/test";

/**
 * T3 (sector-ubicacion): los selects Sector → Ubicación en el drawer del
 * dashboard, alimentados por GET /api/sectores.
 *
 * Lo observable que se pina:
 *  - sin sector elegido, Ubicación está deshabilitada;
 *  - elegir un sector filtra las ubicaciones a las de ese sector;
 *  - crear/editar manda los slugs en el body (y `null` — nunca "" — cuando
 *    quedan "sin asignar", para que el backend guarde NULL);
 *  - cambiar de sector limpia una ubicación que ya no pertenece.
 *
 * El backend no corre: se mockea igual que en telefono.spec.ts.
 */

const HOY = new Date().toLocaleDateString("sv");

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

const RESERVA = {
  id: 1,
  nombre: "Ana Ruiz",
  telefono: "+5493210987654",
  fecha: HOY,
  hora: "21:00:00",
  personas: 2,
  estado: "pendiente",
  detalles: null,
  enviar_recordatorio: true,
  sector: null,
  ubicacion: null,
};

async function mockDashboardApi(page: Page) {
  await page.route("**/api/estados*", (route) =>
    route.fulfill({ json: [{ estado: "pendiente", label: "Pendiente", color: "#94a3b8" }] }),
  );
  await page.route("**/api/sectores*", (route) => route.fulfill({ json: SECTORES }));
  await page.route("**/api/reservas*", (route) => route.fulfill({ json: [] }));
}

test("dashboard: Ubicación está deshabilitada sin sector y se filtra por el sector elegido", async ({
  page,
}) => {
  await mockDashboardApi(page);
  await page.goto("/static/calendar/index.html");
  // resumen-diario (T5): la vista inicial es Resumen Diario (S3); el
  // click en un día del calendario vive en la vista Mes — y navegar
  // evita además la colisión de "Filtrar por sector" del panel nuevo.
  await page.getByRole("tab", { name: "Mes" }).click();
  await page.locator(`[data-date='${HOY}']`).click();
  await expect(page.getByRole("heading", { name: "Nueva reserva" })).toBeVisible();

  const sector = page.getByLabel("Sector");
  const ubicacion = page.getByLabel("Ubicación");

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

/** El input de teléfono es `required` (InputTelefono): sin él el submit
 * nativo no dispara el POST. Mismo llenado que telefono.spec.ts. */
async function llenarTelefono(page: Page) {
  await page.locator(".iti__tel-input").click();
  await page.locator(".iti__tel-input").pressSequentially("93210987654");
}

test("dashboard: crear reserva manda el par sector/ubicacion en el body del POST", async ({
  page,
}) => {
  await mockDashboardApi(page);

  let cuerpoPost: Record<string, unknown> | undefined;
  await page.route("**/api/reservas", async (route) => {
    if (route.request().method() === "POST") {
      cuerpoPost = route.request().postDataJSON();
      return route.fulfill({ json: { ...RESERVA, nombre: "Test Sector" } });
    }
    return route.fulfill({ json: [] });
  });

  await page.goto("/static/calendar/index.html");
  // La vista inicial es Resumen Diario (resumen-diario S3): navegar a
  // Mes para llegar al calendario.
  await page.getByRole("tab", { name: "Mes" }).click();
  await page.locator(`[data-date='${HOY}']`).click();

  await llenarTelefono(page);
  await page.getByLabel("Nombre").fill("Test Sector");
  await page.getByLabel("Sector").selectOption({ label: "Salón" });
  await page.getByLabel("Ubicación").selectOption({ label: "Ventana" });
  await page.getByRole("button", { name: "Crear reserva" }).click();

  await expect(page.getByText("reserva creada")).toBeVisible();
  expect(cuerpoPost?.sector).toBe("salon");
  expect(cuerpoPost?.ubicacion).toBe("ventana");
});

test("dashboard: cambiar de sector limpia la ubicación que ya no pertenece", async ({ page }) => {
  await mockDashboardApi(page);

  let cuerpoPost: Record<string, unknown> | undefined;
  await page.route("**/api/reservas", async (route) => {
    if (route.request().method() === "POST") {
      cuerpoPost = route.request().postDataJSON();
      return route.fulfill({ json: { ...RESERVA, nombre: "Test Reset" } });
    }
    return route.fulfill({ json: [] });
  });

  await page.goto("/static/calendar/index.html");
  // La vista inicial es Resumen Diario (resumen-diario S3): navegar a
  // Mes para llegar al calendario.
  await page.getByRole("tab", { name: "Mes" }).click();
  await page.locator(`[data-date='${HOY}']`).click();

  const sector = page.getByLabel("Sector");
  const ubicacion = page.getByLabel("Ubicación");

  // Elijo Salón → Ventana, y después salto a Patio: "Ventana" no puede
  // sobrevivir (no es una ubicación de Patio).
  await sector.selectOption({ label: "Salón" });
  await ubicacion.selectOption({ label: "Ventana" });
  await sector.selectOption({ label: "Patio" });

  await expect(ubicacion).toHaveValue("");
  await expect(ubicacion.locator("option")).toHaveText(["Sin asignar", "Jardín"]);

  await llenarTelefono(page);
  await page.getByLabel("Nombre").fill("Test Reset");
  await page.getByRole("button", { name: "Crear reserva" }).click();
  await expect(page.getByText("reserva creada")).toBeVisible();
  expect(cuerpoPost?.sector).toBe("patio");
  // Vacío = sin asignar: `null`, nunca "" (el backend guarda NULL).
  expect(cuerpoPost?.ubicacion).toBe(null);
});

test("dashboard: sin sector elegido el POST manda null y null", async ({ page }) => {
  await mockDashboardApi(page);

  let cuerpoPost: Record<string, unknown> | undefined;
  await page.route("**/api/reservas", async (route) => {
    if (route.request().method() === "POST") {
      cuerpoPost = route.request().postDataJSON();
      return route.fulfill({ json: { ...RESERVA, nombre: "Test Sin Sector" } });
    }
    return route.fulfill({ json: [] });
  });

  await page.goto("/static/calendar/index.html");
  // La vista inicial es Resumen Diario (resumen-diario S3): navegar a
  // Mes para llegar al calendario.
  await page.getByRole("tab", { name: "Mes" }).click();
  await page.locator(`[data-date='${HOY}']`).click();

  await llenarTelefono(page);
  await page.getByLabel("Nombre").fill("Test Sin Sector");
  await page.getByRole("button", { name: "Crear reserva" }).click();
  await expect(page.getByText("reserva creada")).toBeVisible();
  expect(cuerpoPost?.sector).toBe(null);
  expect(cuerpoPost?.ubicacion).toBe(null);
});

test("dashboard: editar una reserva existente carga su sector y ubicación", async ({ page }) => {
  await mockDashboardApi(page);
  await page.route("**/api/reservas*", (route) =>
    route.fulfill({ json: [{ ...RESERVA, sector: "salon", ubicacion: "barra" }] }),
  );

  let cuerpoPatch: Record<string, unknown> | undefined;
  await page.route("**/api/reservas/1", async (route) => {
    if (route.request().method() === "PATCH") {
      cuerpoPatch = route.request().postDataJSON();
      return route.fulfill({ json: { ...RESERVA, sector: "salon", ubicacion: "barra" } });
    }
    return route.fulfill({ json: [] });
  });

  await page.goto("/static/calendar/index.html");
  // La vista inicial es Resumen Diario (resumen-diario S3): el evento
  // queda en el calendario, así que navegamos a Mes. Navegar evita
  // además la colisión de "Filtrar por sector" del panel nuevo.
  await page.getByRole("tab", { name: "Mes" }).click();
  await page.getByText("Ana Ruiz").first().click();
  await expect(page.getByRole("dialog")).toBeVisible();

  // El draft trae el sector/ubicación guardados en la reserva.
  await expect(page.getByLabel("Sector")).toHaveValue("salon");
  await expect(page.getByLabel("Ubicación")).toHaveValue("barra");

  // Guardar sin tocar nada conserva el par.
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText("reserva guardada")).toBeVisible();
  expect(cuerpoPatch?.sector).toBe("salon");
  expect(cuerpoPatch?.ubicacion).toBe("barra");
});
