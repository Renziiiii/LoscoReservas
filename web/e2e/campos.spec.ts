import { expect, test, type Page } from "@playwright/test";

/**
 * T8 (sector-ubicacion): campos "Seña abonada ($)" y "Motivo" en el drawer
 * del dashboard (S9, S10).
 *
 * Lo observable que se pina:
 *  - crear con seña y motivo los manda en el body del POST;
 *  - editar una reserva existente los precarga en el draft y el PATCH
 *    los conserva;
 *  - dejarlos vacíos manda `null` (nunca "") para que el backend guarde
 *    NULL.
 *
 * El backend no corre: se mockea igual que en sectores.spec.ts.
 */

const HOY = new Date().toLocaleDateString("sv");

const SECTORES = [
  {
    id: 1,
    nombre: "Salón",
    slug: "salon",
    orden: 0,
    ubicaciones: [],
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
  sena_abonada: null,
  motivo: null,
};

async function mockDashboardApi(page: Page) {
  await page.route("**/api/estados*", (route) =>
    route.fulfill({ json: [{ estado: "pendiente", label: "Pendiente", color: "#94a3b8" }] }),
  );
  await page.route("**/api/sectores*", (route) => route.fulfill({ json: SECTORES }));
  await page.route("**/api/reservas*", (route) => route.fulfill({ json: [] }));
}

/** El input de teléfono es `required` (InputTelefono): sin él el submit
 * nativo no dispara el POST. Mismo llenado que telefono.spec.ts. */
async function llenarTelefono(page: Page) {
  await page.locator(".iti__tel-input").click();
  await page.locator(".iti__tel-input").pressSequentially("93210987654");
}

test("dashboard: crear reserva manda sena_abonada y motivo en el body del POST", async ({
  page,
}) => {
  await mockDashboardApi(page);

  let cuerpoPost: Record<string, unknown> | undefined;
  await page.route("**/api/reservas", async (route) => {
    if (route.request().method() === "POST") {
      cuerpoPost = route.request().postDataJSON();
      return route.fulfill({ json: { ...RESERVA, nombre: "Test Seña" } });
    }
    return route.fulfill({ json: [] });
  });

  await page.goto("/static/calendar/index.html");
  // resumen-diario (T5): la vista inicial es Resumen Diario (S3); el
  // alta por click en un día vive en el calendario → navegar a Mes.
  await page.getByRole("tab", { name: "Mes" }).click();
  await page.locator(`[data-date='${HOY}']`).click();
  await expect(page.getByRole("heading", { name: "Nueva reserva" })).toBeVisible();

  await llenarTelefono(page);
  await page.getByLabel("Nombre").fill("Test Seña");
  await page.getByLabel("Seña abonada ($)").fill("200");
  await page.getByLabel("Motivo").fill("Cumple");
  await page.getByRole("button", { name: "Crear reserva" }).click();

  await expect(page.getByText("reserva creada")).toBeVisible();
  expect(cuerpoPost?.sena_abonada).toBe(200);
  expect(cuerpoPost?.motivo).toBe("Cumple");
});

test("dashboard: editar una reserva existente precarga seña y motivo y los conserva en el PATCH", async ({
  page,
}) => {
  await mockDashboardApi(page);
  await page.route("**/api/reservas*", (route) =>
    route.fulfill({
      json: [{ ...RESERVA, sena_abonada: 500, motivo: "Despedida" }],
    }),
  );

  let cuerpoPatch: Record<string, unknown> | undefined;
  await page.route("**/api/reservas/1", async (route) => {
    if (route.request().method() === "PATCH") {
      cuerpoPatch = route.request().postDataJSON();
      return route.fulfill({
        json: { ...RESERVA, sena_abonada: 500, motivo: "Despedida" },
      });
    }
    return route.fulfill({ json: [] });
  });

  await page.goto("/static/calendar/index.html");
  await page.getByText("Ana Ruiz").first().click();
  await expect(page.getByRole("dialog")).toBeVisible();

  // El draft trae la seña y el motivo guardados en la reserva.
  await expect(page.getByLabel("Seña abonada ($)")).toHaveValue("500");
  await expect(page.getByLabel("Motivo")).toHaveValue("Despedida");

  // Guardar sin tocar nada conserva los dos valores.
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText("reserva guardada")).toBeVisible();
  expect(cuerpoPatch?.sena_abonada).toBe(500);
  expect(cuerpoPatch?.motivo).toBe("Despedida");
});

test("dashboard: seña y motivo vacíos viajan como null en el POST (nunca \"\")", async ({
  page,
}) => {
  await mockDashboardApi(page);

  let cuerpoPost: Record<string, unknown> | undefined;
  await page.route("**/api/reservas", async (route) => {
    if (route.request().method() === "POST") {
      cuerpoPost = route.request().postDataJSON();
      return route.fulfill({ json: { ...RESERVA, nombre: "Test Vacío" } });
    }
    return route.fulfill({ json: [] });
  });

  await page.goto("/static/calendar/index.html");
  // resumen-diario (T5): la vista inicial es Resumen Diario (S3); el
  // alta por click en un día vive en el calendario → navegar a Mes.
  await page.getByRole("tab", { name: "Mes" }).click();
  await page.locator(`[data-date='${HOY}']`).click();
  await expect(page.getByRole("heading", { name: "Nueva reserva" })).toBeVisible();

  await llenarTelefono(page);
  await page.getByLabel("Nombre").fill("Test Vacío");
  await page.getByRole("button", { name: "Crear reserva" }).click();

  await expect(page.getByText("reserva creada")).toBeVisible();
  // Vacío = sin seña / sin motivo: `null`, nunca "" (el backend guarda NULL).
  expect(cuerpoPost?.sena_abonada).toBe(null);
  expect(cuerpoPost?.motivo).toBe(null);
});
