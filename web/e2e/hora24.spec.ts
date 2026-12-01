import { expect, test, type Page } from "@playwright/test";

/**
 * El selector de hora tiene que mostrar SIEMPRE 24 h, en el dashboard y en
 * el iframe de Chatwoot.
 *
 * `<input type="time">` no sirve: su formato lo decide el locale del
 * navegador (con AM/PM en en-US) y el atributo `lang` no lo cambia —
 * Chromium lo ignora (whatwg/html#6698). Por eso el panel usa un control
 * propio, con dos <select> (horas 00-23, minutos 00-59) que exponen el
 * mismo contrato "HH:MM" que espera la API (app/schemas.py: hora: time).
 *
 * Lo observable que se pina: 24 opciones de hora, 60 de minuto, ningún
 * AM/PM, ningún input nativo type="time", y el POST con "HH:MM".
 */

const ESTADOS = [{ estado: "pendiente", label: "Pendiente", color: "#94a3b8" }];

const RESERVA = {
  id: 1,
  nombre: "Ana Ruiz",
  telefono: "+5493210987654",
  fecha: new Date().toLocaleDateString("sv"),
  hora: "21:00:00",
  personas: 2,
  estado: "pendiente",
  detalles: null,
  enviar_recordatorio: true,
};

async function mockDashboardApi(page: Page) {
  await page.route("**/api/estados*", (route) => route.fulfill({ json: ESTADOS }));
  await page.route("**/api/reservas*", (route) => route.fulfill({ json: [] }));
}

test("dashboard: el selector de hora es 24 h y el POST manda HH:MM", async ({ page }) => {
  await mockDashboardApi(page);

  let bodyHora: string | undefined;
  await page.route("**/api/reservas", async (route) => {
    if (route.request().method() === "POST") {
      bodyHora = route.request().postDataJSON().hora;
      return route.fulfill({ json: RESERVA });
    }
    return route.fulfill({ json: [] });
  });

  await page.goto("/static/calendar/index.html");
  const hoy = new Date().toLocaleDateString("sv");
  await page.locator(`[data-date='${hoy}']`).click();
  await expect(page.getByRole("heading", { name: "Nueva reserva" })).toBeVisible();

  const horas = page.locator('select[data-hora="hh"]');
  const minutos = page.locator('select[data-hora="mm"]');
  await expect(horas).toBeVisible();
  await expect(minutos).toBeVisible();
  // 00..23 y 00..59: nunca AM/PM, nunca el picker nativo del navegador.
  await expect(horas.locator("option")).toHaveCount(24);
  await expect(minutos.locator("option")).toHaveCount(60);
  await expect(horas.locator("option").first()).toHaveText("00");
  await expect(horas.locator("option").last()).toHaveText("23");
  await expect(minutos.locator("option").last()).toHaveText("59");
  await expect(page.locator('input[type="time"]')).toHaveCount(0);

  // Elegir 22:45 a mano y guardar: el contrato con la API sigue siendo HH:MM.
  await horas.selectOption("22");
  await minutos.selectOption("45");
  await page.getByLabel("Nombre").fill("Test");
  const tel = page.locator(".iti__tel-input");
  await tel.click();
  await tel.pressSequentially("93210987654");
  await tel.blur();
  await page.getByRole("button", { name: "Crear reserva" }).click();

  expect(bodyHora).toBe("22:45");
});

test("dashboard: al editar, el selector muestra la hora de la reserva", async ({ page }) => {
  await page.route("**/api/estados*", (route) => route.fulfill({ json: ESTADOS }));
  await page.route("**/api/reservas*", (route) => route.fulfill({ json: [RESERVA] }));

  await page.goto("/static/calendar/index.html");
  await page.getByText("Ana Ruiz").first().click();
  await expect(page.getByRole("heading").filter({ hasText: /Reserva Nº/ })).toBeVisible();

  await expect(page.locator('select[data-hora="hh"]')).toHaveValue("21");
  await expect(page.locator('select[data-hora="mm"]')).toHaveValue("00");
});

test("iframe: el selector de hora es 24 h", async ({ page }) => {
  await page.route("**/iframe/estados.json*", (route) => route.fulfill({ json: ESTADOS }));
  await page.route("**/iframe/reservas.json*", (route) => route.fulfill({ json: [] }));

  await page.goto("/static/calendar/iframe.html?key=test");
  await page.evaluate(() =>
    window.postMessage(
      { event: "appContext", data: { contact: { id: 7, name: "Nico", phone_number: "" } } },
      "*",
    ),
  );
  // El iframe abre en vista MES: el click en la celda del día abre el panel.
  const hoy = new Date().toLocaleDateString("sv");
  await page.locator(`[data-date='${hoy}']`).first().click({ force: true });
  await expect(page.getByRole("heading", { name: "Nueva reserva" })).toBeVisible();

  const horas = page.locator('select[data-hora="hh"]');
  await expect(horas).toBeVisible();
  await expect(horas.locator("option")).toHaveCount(24);
  await expect(page.locator('select[data-hora="mm"] option')).toHaveCount(60);
  await expect(page.locator('input[type="time"]')).toHaveCount(0);
});
