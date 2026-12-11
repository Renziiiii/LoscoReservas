import { expect, test, type Page } from "@playwright/test";

/**
 * El calendario es un tema propio (FullCalendar `forma`) con su propia
 * paleta: no alcanza con la clase `dark` de tokens.css. Su variante oscura
 * se activa con `data-color-scheme="dark"`, que el script de arranque de
 * cada entrypoint tiene que poner junto con la clase.
 *
 * Lo observable: con el sistema en oscuro, ningún fondo del calendario
 * puede seguir siendo blanco y los números de día tienen que ser claros.
 */

async function mockDashboardApi(page: Page) {
  await page.route("**/api/estados*", (route) =>
    route.fulfill({ json: [{ estado: "pendiente", label: "Pendiente", color: "#94a3b8" }] }),
  );
  await page.route("**/api/reservas*", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/sectores*", (route) => route.fulfill({ json: [] }));
}

test.describe("sistema en modo oscuro", () => {
  test.use({ colorScheme: "dark" });

  test("dashboard: el calendario también queda oscuro", async ({ page }) => {
    await mockDashboardApi(page);
    await page.goto("/static/calendar/index.html");

    const estado = await page.evaluate(() => {
      const celda = document.querySelector("[data-date]") as HTMLElement;
      const blancos = [...document.querySelectorAll<HTMLElement>("main *")].filter(
        (el) => getComputedStyle(el).backgroundColor === "rgb(255, 255, 255)",
      );
      return {
        claseHtml: document.documentElement.className,
        esquema: document.documentElement.dataset.colorScheme ?? "",
        fondosBlancos: blancos.length,
        colorDia: getComputedStyle(celda).color,
      };
    });

    expect(estado.claseHtml).toContain("dark");
    expect(estado.esquema).toBe("dark");
    expect(estado.fondosBlancos).toBe(0);
    expect(estado.colorDia).toBe("rgb(255, 255, 255)");
  });

  test("el iframe de Chatwoot también queda oscuro", async ({ page }) => {
    await page.route("**/iframe/estados.json*", (route) =>
      route.fulfill({ json: [{ estado: "pendiente", label: "Pendiente", color: "#94a3b8" }] }),
    );
    await page.route("**/iframe/reservas.json*", (route) => route.fulfill({ json: [] }));
    await page.route("**/iframe/sectores.json*", (route) => route.fulfill({ json: [] }));

    await page.goto("/static/calendar/iframe.html?key=test");
    await page.evaluate(() =>
      window.postMessage(
        { event: "appContext", data: { contact: { id: 7, name: "Nico", phone_number: "" } } },
        "*",
      ),
    );

    const estado = await page.evaluate(() => {
      const celda = document.querySelector("[data-date]") as HTMLElement;
      const blancos = [...document.querySelectorAll<HTMLElement>("main *")].filter(
        (el) => getComputedStyle(el).backgroundColor === "rgb(255, 255, 255)",
      );
      return {
        esquema: document.documentElement.dataset.colorScheme ?? "",
        fondosBlancos: blancos.length,
        colorDia: getComputedStyle(celda).color,
      };
    });

    expect(estado.esquema).toBe("dark");
    expect(estado.fondosBlancos).toBe(0);
    expect(estado.colorDia).toBe("rgb(255, 255, 255)");
  });
});
