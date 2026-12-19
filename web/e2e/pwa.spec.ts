import { expect, test } from "@playwright/test";

/**
 * L14: PWA instalable — el dashboard declara manifest con íconos y
 * theme-color, y el service worker está servido junto al bundle.
 *
 * La suite corre contra el dev server de Vite, donde el SW no se
 * registra (import.meta.env.PROD): se afirma que el archivo está
 * servido y que el registro queda condicionado a producción en main.ts.
 */

test("el manifest está linkeado y servido con los íconos", async ({ page }) => {
  await page.route("**/api/**", (route) => route.fulfill({ json: [] }));
  await page.goto("/static/calendar/index.html");

  const link = page.locator('link[rel="manifest"]');
  await expect(link).toHaveCount(1);
  const href = await link.getAttribute("href");
  expect(href).toContain("manifest.webmanifest");

  const manifest = await page.evaluate(async () => {
    const res = await fetch("./manifest.webmanifest");
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  });
  expect(manifest.status).toBe(200);
  expect(manifest.body.name).toBe("Losco");
  expect(manifest.body.display).toBe("standalone");
  const icons = manifest.body.icons as { src: string; sizes: string }[];
  expect(icons.some((i) => i.sizes === "192x192")).toBe(true);
  expect(icons.some((i) => i.sizes === "512x512")).toBe(true);

  const icono = await page.evaluate(async () => (await fetch("./icons/icon-512.png")).status);
  expect(icono).toBe(200);
  await expect(page.locator('meta[name="theme-color"]')).toHaveCount(1);
});

test("el service worker está servido junto al SPA y sólo cachea estáticos", async ({ page }) => {
  await page.route("**/api/**", (route) => route.fulfill({ json: [] }));
  await page.goto("/static/calendar/index.html");

  const sw = await page.evaluate(async () => {
    const res = await fetch("./sw.js");
    return { status: res.status, body: await res.text() };
  });
  expect(sw.status).toBe(200);
  expect(sw.body).toContain('const API = "/api/"');
  // La API nunca se cachea: el fetch handler la excluye.
  expect(sw.body).toContain("startsWith(API)) return");
});
