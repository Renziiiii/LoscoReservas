import { expect, test, type Page } from "@playwright/test";

/**
 * loscotask (T3): panel de Tareas — S4 (AreaBox colapsable), S5 (TaskRow),
 * S8 (selector de áreas multiselección + Todas) y S9 (persistencia por
 * usuario en localStorage).
 *
 * El backend no corre: la API se mockea con page.route, igual que el
 * resto de los specs.
 */

const HOY = new Date().toLocaleDateString("sv");

function isoMasDias(iso: string, delta: number): string {
  const [a, m, d] = iso.split("-").map(Number);
  const f = new Date(a, m - 1, d + delta);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${f.getFullYear()}-${pad(f.getMonth() + 1)}-${pad(f.getDate())}`;
}

async function mockApis(page: Page) {
  await page.route("**/api/estados*", (route) =>
    route.fulfill({ json: [{ estado: "pendiente", label: "Pendiente", color: "#94a3b8" }] }),
  );
  await page.route("**/api/reservas*", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/sectores*", (route) => route.fulfill({ json: [] }));
}

async function openTareas(page: Page, username: string | null = "cuqui") {
  await mockApis(page);
  let usuario = username;
  await page.route("**/api/auth/me*", (route) =>
    route.fulfill({ json: { username: usuario } }),
  );
  await page.goto("/static/calendar/index.html");
  await page.getByRole("button", { name: "Tareas" }).click();
  // Setter para cambiar el usuario mockeado entre recargas.
  return {
    cambiarUsuario: async (nuevo: string | null) => {
      usuario = nuevo;
    },
  };
}

const chip = (page: Page, id: string) => page.getByTestId(`area-chip-${id}`);
const box = (page: Page, id: string) => page.getByTestId(`area-box-${id}`);
const tarea = (page: Page, id: string) => page.getByTestId(`task-${id}`);

test.describe("LoscoTask — panel de Tareas", () => {
  test("S4/S5: muestra las 5 áreas con bullet, contadores y global 12/42", async ({ page }) => {
    await openTareas(page);

    await expect(page.getByRole("heading", { name: "Tareas por área" })).toBeVisible();
    await expect(page.getByTestId("global-tareas")).toContainText("12/42 tareas");

    const esperado = [
      ["caja", "Caja", "(5/5)", "rgb(229, 70, 102)"],
      ["salon-pb", "Salón PB", "(3/16)", "rgb(14, 179, 158)"],
      ["salon-pa", "Salón PA", "(0/6)", "rgb(126, 182, 255)"],
      ["ambiente", "Ambiente", "(4/6)", "rgb(255, 214, 10)"],
      ["barra", "Barra", "(0/9)", "rgb(39, 129, 246)"],
    ] as const;

    await expect(page.locator("[data-area-chip]")).toHaveCount(5);
    for (const [id, nombre, conteo, color] of esperado) {
      const c = chip(page, id);
      await expect(c).toBeVisible();
      await expect(c).toContainText(nombre);
      await expect(c).toContainText(conteo);
      const bullet = c.getByTestId("area-bullet");
      await expect(bullet).toBeVisible();
      expect(await bullet.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(color);
    }

    // Planilla: las 5 secciones con su header colapsable y filas de tarea.
    await expect(page.locator("[data-area-box]")).toHaveCount(5);
    await expect(tarea(page, "caja-1")).toBeVisible();
    await expect(tarea(page, "bar-9")).toBeVisible();
    await expect(box(page, "caja").getByRole("button", { name: /Caja/ })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  test("S8: filtro multiselección por chips y Todas restablece", async ({ page }) => {
    await openTareas(page);

    // Todas activo al inicio: las 5 áreas visibles.
    for (const id of ["caja", "salon-pb", "salon-pa", "ambiente", "barra"]) {
      await expect(box(page, id)).toBeVisible();
      await expect(chip(page, id)).toHaveAttribute("aria-pressed", "true");
    }
    await expect(chip(page, "todas")).toHaveAttribute("aria-pressed", "true");

    // Clic en Salón PB: sólo esa sección.
    await chip(page, "salon-pb").click();
    await expect(box(page, "salon-pb")).toBeVisible();
    await expect(page.locator("[data-area-box]")).toHaveCount(1);
    await expect(chip(page, "salon-pb")).toHaveAttribute("aria-pressed", "true");
    await expect(chip(page, "caja")).toHaveAttribute("aria-pressed", "false");
    await expect(chip(page, "todas")).toHaveAttribute("aria-pressed", "false");

    // Clic en Caja: ahora se muestran las dos (multiselección).
    await chip(page, "caja").click();
    await expect(box(page, "salon-pb")).toBeVisible();
    await expect(box(page, "caja")).toBeVisible();
    await expect(page.locator("[data-area-box]")).toHaveCount(2);
    await expect(chip(page, "caja")).toHaveAttribute("aria-pressed", "true");
    await expect(chip(page, "salon-pb")).toHaveAttribute("aria-pressed", "true");
    await expect(chip(page, "barra")).toHaveAttribute("aria-pressed", "false");

    // Clic en Todas: se restablecen las 5.
    await chip(page, "todas").click();
    await expect(page.locator("[data-area-box]")).toHaveCount(5);
    await expect(chip(page, "todas")).toHaveAttribute("aria-pressed", "true");

    // El filtro persiste al recargar (S9).
    await chip(page, "salon-pa").click();
    await expect(page.locator("[data-area-box]")).toHaveCount(1);
    await page.reload();
    await expect(page.locator("[data-area-box]")).toHaveCount(1);
    await expect(box(page, "salon-pa")).toBeVisible();
  });

  test("S4/S9: colapsar un área oculta sus filas y persiste tras recargar", async ({ page }) => {
    await openTareas(page);

    const header = box(page, "caja").getByRole("button", { name: /Caja/ });
    await expect(header).toHaveAttribute("aria-expanded", "true");
    await expect(tarea(page, "caja-1")).toBeVisible();

    await header.click();
    await expect(header).toHaveAttribute("aria-expanded", "false");
    await expect(tarea(page, "caja-1")).toHaveCount(0);
    // Las otras áreas siguen abiertas.
    await expect(tarea(page, "spb-1")).toBeVisible();

    await page.reload();
    const headerTras = box(page, "caja").getByRole("button", { name: /Caja/ });
    await expect(headerTras).toHaveAttribute("aria-expanded", "false");
    await expect(tarea(page, "caja-1")).toHaveCount(0);

    await headerTras.click();
    await expect(tarea(page, "caja-1")).toBeVisible();
  });

  test("S9: check de hoy persiste para el usuario y es independiente entre usuarios", async ({
    page,
  }) => {
    const api = await openTareas(page, "cuqui");

    // spb-4 arranca sin marcar (diasHechos = 0).
    const check = tarea(page, "spb-4").locator(`[data-date="${HOY}"]`);
    await expect(check).toHaveAttribute("aria-checked", "false");

    await check.click();
    await expect(check).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("global-tareas")).toContainText("13/42 tareas");

    // Mismo usuario tras recargar: sigue marcado.
    await page.reload();
    await expect(tarea(page, "spb-4").locator(`[data-date="${HOY}"]`)).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(page.getByTestId("global-tareas")).toContainText("13/42 tareas");

    // Otro usuario: su propio estado, sin el check de cuqui.
    await api.cambiarUsuario("otro");
    await page.reload();
    await expect(page.getByTestId("sidebar-user")).toContainText("otro");
    await expect(tarea(page, "spb-4").locator(`[data-date="${HOY}"]`)).toHaveAttribute(
      "aria-checked",
      "false",
    );
    await expect(page.getByTestId("global-tareas")).toContainText("12/42 tareas");

    // Y cuqui conserva el suyo.
    await api.cambiarUsuario("cuqui");
    await page.reload();
    await expect(page.getByTestId("sidebar-user")).toContainText("cuqui");
    await expect(tarea(page, "spb-4").locator(`[data-date="${HOY}"]`)).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  test("S5/S8: Solo pendientes oculta las tareas hechas del período y las restaura", async ({
    page,
  }) => {
    await openTareas(page);

    // caja-1 está hecha hoy (diasHechos = 5); spa-1 no.
    await expect(tarea(page, "caja-1")).toBeVisible();
    await expect(tarea(page, "spa-1")).toBeVisible();

    const soloPendientes = page.getByRole("checkbox", { name: "Solo pendientes" });
    await soloPendientes.check();
    await expect(tarea(page, "caja-1")).toHaveCount(0);
    await expect(tarea(page, "spa-1")).toBeVisible();

    await soloPendientes.uncheck();
    await expect(tarea(page, "caja-1")).toBeVisible();
  });

  test("Período: ‹ › mueve la ventana de 5 días y la columna del período", async ({ page }) => {
    await openTareas(page);

    const labels = box(page, "caja").getByTestId("weekday-label");
    await expect(labels).toHaveCount(5);
    const antes = await labels.allTextContents();

    // El input de período arranca en hoy y la columna del período es hoy.
    const inputPeriodo = page.getByLabel("Período");
    await expect(inputPeriodo).toHaveValue(HOY);
    const marcado = await page
      .locator('[data-testid="task-caja-1"] [data-periodo="true"]')
      .getAttribute("data-date");
    expect(marcado).toBe(HOY);

    // Un check hecho hoy no se corre de fecha.
    const check = tarea(page, "spb-4").locator(`[data-date="${HOY}"]`);
    await check.click();
    await expect(check).toHaveAttribute("aria-checked", "true");

    await page.getByRole("button", { name: "Día siguiente" }).click();

    const manana = isoMasDias(HOY, 1);
    await expect(inputPeriodo).toHaveValue(manana);
    const despues = await labels.allTextContents();
    expect(despues).not.toEqual(antes);
    // La ventana se corrió un día: el primer label es el segundo anterior.
    expect(despues[0]).toBe(antes[1]);

    // La columna marcada como período siguió al nuevo día.
    const marcadoManana = await page
      .locator('[data-testid="task-caja-1"] [data-periodo="true"]')
      .getAttribute("data-date");
    expect(marcadoManana).toBe(manana);
    await expect(
      tarea(page, "spb-4").locator(`[data-date="${HOY}"]`),
    ).toHaveAttribute("aria-checked", "true");
    await expect(
      tarea(page, "spb-4").locator(`[data-date="${manana}"]`),
    ).toHaveAttribute("aria-checked", "false");

    // ‹ vuelve al día anterior.
    await page.getByRole("button", { name: "Día anterior" }).click();
    await expect(inputPeriodo).toHaveValue(HOY);
  });

  test("S9: las observaciones se persisten por usuario tras recargar", async ({ page }) => {
    await openTareas(page);

    const obs = tarea(page, "spa-1").getByPlaceholder("Anotar…");
    await expect(obs).toHaveValue("");
    await obs.fill("Falta reponer jabón");
    await expect(obs).toHaveValue("Falta reponer jabón");

    await page.reload();
    await expect(tarea(page, "spa-1").getByPlaceholder("Anotar…")).toHaveValue(
      "Falta reponer jabón",
    );
  });
});
