import { expect, test } from "@playwright/test";

/**
 * Reporte de Valen 2026-12-22: con la cookie vencida el dashboard se
 * quedaba mudo (calendario "vacío", "logueado pero a la vez no"). Ahora
 * cualquier 401 de la API manda al login, que explica el motivo.
 *
 * El backend no corre: la API se mockea con page.route, igual que en
 * apps.spec.ts.
 */

test("un 401 de la API redirige al login con expiro=1", async ({ page }) => {
  const sinSesion = (route: Parameters<Parameters<typeof page.route>[1]>[0]) =>
    route.fulfill({ status: 401, json: { detail: "not authenticated" } });
  await page.route("**/api/auth/me*", sinSesion);
  await page.route("**/api/estados*", sinSesion);
  await page.route("**/api/sectores*", sinSesion);
  await page.route("**/api/ajustes*", sinSesion);
  await page.route("**/api/reservas*", sinSesion);

  await page.goto("/");
  await expect(page).toHaveURL(/\/login\?expiro=1/);
});
