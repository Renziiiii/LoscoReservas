import { expect, test, type Page } from "@playwright/test";

/**
 * loscotask (T3): panel de Tareas — S4 (AreaBox colapsable), S5 (TaskRow),
 * S8 (selector de áreas multiselección + Todas) y S9 (persistencia por
 * usuario en localStorage).
 *
 * El backend no corre: la API se mockea con page.route, igual que el
 * resto de los specs.
 */

const HOY = "2026-12-18";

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

type TareaApi = {
  id: number;
  area_id: number;
  nombre: string;
  resp: string | null;
  orden: number;
};
type AreaApi = {
  id: number;
  nombre: string;
  color: string | null;
  orden: number;
  tareas: TareaApi[];
};
type CheckApi = {
  tarea_id: number;
  fecha: string;
  hecho: boolean;
  actualizado_por: string;
};
type PersonaApi = { id: number; nombre: string };
type TareasMockState = {
  areas: AreaApi[];
  checks: CheckApi[];
  personas: PersonaApi[];
  requests: { method: string; path: string; body?: unknown }[];
  nextId: number;
};

function normalizarAreas(areas: AreaApi[]): AreaApi[] {
  return areas
    .map((a) => ({ ...a, tareas: a.tareas.map((t) => ({ ...t })) }))
    .sort((a, b) => a.orden - b.orden || a.id - b.id);
}

/** Mock stateful de /api/tareas/** (areas, tareas, checks, personas). */
async function mockTareasApi(
  page: Page,
  initial: { areas: AreaApi[]; checks?: CheckApi[]; personas?: PersonaApi[] },
  username = "cuqui",
): Promise<TareasMockState> {
  const state: TareasMockState = {
    areas: initial.areas,
    checks: initial.checks ?? [],
    personas: initial.personas ?? [],
    requests: [],
    nextId: 500,
  };
  await page.route("**/api/tareas/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^\/api\/tareas/, "");
    const method = req.method();
    const body = req.postData() ? req.postDataJSON() : undefined;
    state.requests.push({ method, path, body });

    const json = (data: unknown, status = 200) =>
      route.fulfill({ status, json: data });

    if (method === "GET" && path === "/areas") {
      return json(normalizarAreas(state.areas));
    }
    if (method === "POST" && path === "/areas") {
      const nueva: AreaApi = {
        id: state.nextId++,
        nombre: String(body?.nombre ?? "").trim(),
        color: body?.color ?? null,
        orden: Number(body?.orden ?? 0),
        tareas: [],
      };
      state.areas.push(nueva);
      return json(nueva, 201);
    }
    const areaMatch = path.match(/^\/areas\/(\d+)$/);
    if (areaMatch) {
      const id = Number(areaMatch[1]);
      const area = state.areas.find((a) => a.id === id);
      if (!area) return json({ detail: "área no encontrada" }, 404);
      if (method === "PATCH") {
        if ("nombre" in body) area.nombre = String(body.nombre).trim();
        if ("color" in body) area.color = body.color;
        if ("orden" in body) area.orden = Number(body.orden ?? 0);
        return json(area);
      }
      if (method === "DELETE") {
        if (area.tareas.length > 0) {
          return json(
            {
              detail: `el área tiene ${area.tareas.length} tarea(s): movelas o eliminalas antes de borrar el área`,
            },
            409,
          );
        }
        state.areas = state.areas.filter((a) => a.id !== id);
        return json({ eliminado: id });
      }
    }
    if (method === "POST" && path === "/tareas") {
      const area = state.areas.find((a) => a.id === Number(body?.area_id));
      if (!area) return json({ detail: "área no encontrada" }, 404);
      const nueva: TareaApi = {
        id: state.nextId++,
        area_id: area.id,
        nombre: String(body?.nombre ?? "").trim(),
        resp: body?.resp ? String(body.resp) : null,
        orden: Number(body?.orden ?? 0),
      };
      area.tareas.push(nueva);
      return json(nueva, 201);
    }
    const tareaMatch = path.match(/^\/tareas\/(\d+)$/);
    if (tareaMatch) {
      const id = Number(tareaMatch[1]);
      let tarea: TareaApi | undefined;
      let areaActual: AreaApi | undefined;
      for (const a of state.areas) {
        const encontrada = a.tareas.find((t) => t.id === id);
        if (encontrada) {
          tarea = encontrada;
          areaActual = a;
        }
      }
      if (!tarea || !areaActual) return json({ detail: "tarea no encontrada" }, 404);
      if (method === "PATCH") {
        if ("nombre" in body) tarea.nombre = String(body.nombre).trim();
        if ("resp" in body) tarea.resp = body.resp ? String(body.resp) : null;
        if ("area_id" in body) {
          const destino = state.areas.find((a) => a.id === Number(body.area_id));
          if (!destino) return json({ detail: "área no encontrada" }, 404);
          if (destino.id !== areaActual.id) {
            areaActual.tareas = areaActual.tareas.filter((t) => t.id !== id);
            tarea.area_id = destino.id;
            destino.tareas.push(tarea);
          }
        }
        return json(tarea);
      }
      if (method === "DELETE") {
        if (state.checks.some((c) => c.tarea_id === id)) {
          return json(
            { detail: "la tarea tiene eventos de cumplimiento: no se puede eliminar" },
            409,
          );
        }
        areaActual.tareas = areaActual.tareas.filter((t) => t.id !== id);
        return json({ eliminado: id });
      }
    }
    if (method === "GET" && path === "/checks") {
      const desde = url.searchParams.get("desde") ?? "";
      const hasta = url.searchParams.get("hasta") ?? "";
      return json(
        state.checks.filter((c) => c.fecha >= desde && c.fecha <= hasta),
      );
    }
    const checkMatch = path.match(/^\/checks\/(\d+)\/(\d{4}-\d{2}-\d{2})$/);
    if (method === "PUT" && checkMatch) {
      const tareaId = Number(checkMatch[1]);
      const fecha = checkMatch[2];
      const hecho = Boolean(body?.hecho);
      state.checks = state.checks.filter(
        (c) => !(c.tarea_id === tareaId && c.fecha === fecha),
      );
      const fila: CheckApi = {
        tarea_id: tareaId,
        fecha,
        hecho,
        actualizado_por: username,
      };
      state.checks.push(fila);
      return json(fila);
    }
    if (method === "GET" && path === "/personas") {
      return json(state.personas);
    }
    return json({ detail: "not found" }, 404);
  });
  return state;
}

async function openTareas(
  page: Page,
  username: string | null = "cuqui",
  opciones: {
    isAdmin?: boolean;
    tareas?: { areas: AreaApi[]; checks?: CheckApi[]; personas?: PersonaApi[] } | "404";
  } = {},
) {
  await mockApis(page);
  let usuario = username;
  let isAdmin = opciones.isAdmin ?? false;
  if (!opciones.tareas || opciones.tareas === "404") {
    await page.route("**/api/tareas/**", (route) => route.fulfill({ status: 404, json: { detail: "not found" } }));
  }
  let tareasState: TareasMockState | null = null;
  if (opciones.tareas && opciones.tareas !== "404") {
    tareasState = await mockTareasApi(page, opciones.tareas, username ?? "anon");
  }
  await page.route("**/api/auth/me*", (route) =>
    route.fulfill({ json: { username: usuario, is_admin: isAdmin } }),
  );
  await page.clock.setFixedTime(new Date(2026, 11, 18, 12, 0, 0));
  await page.goto("/static/calendar/index.html");
  await page.getByRole("button", { name: "Tareas" }).click();
  // Setter para cambiar el usuario mockeado entre recargas.
  return {
    estado: tareasState,
    cambiarUsuario: async (nuevo: string | null, admin = false) => {
      usuario = nuevo;
      isAdmin = admin;
    },
  };
}

const chip = (page: Page, id: string) => page.getByTestId(`area-chip-${id}`);
const box = (page: Page, id: string) => page.getByTestId(`area-box-${id}`);
const tarea = (page: Page, id: string) => page.getByTestId(`task-${id}`);

test.describe("LoscoTask — panel de Tareas", () => {
  test("S4/S5: muestra las 5 áreas con bullet, contadores y global 12/42", async ({ page }) => {
    await openTareas(page);
    await page.getByTestId("modo-dia").click();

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
    await expect(box(page, "caja").getByTestId("area-toggle")).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  test("R3-001: una selección guardada con IDs inexistentes no deja el panel vacío", async ({ page }) => {
    // Restos de una selección de la era demo (IDs que ya no existen): la
    // saneado debe mostrar todas las áreas, no una planilla vacía.
    await page.addInitScript(() => {
      localStorage.setItem("losco.tareas.seleccion.cuqui", JSON.stringify(["area-vieja", "otra-vieja"]));
    });
    await openTareas(page);
    for (const id of ["caja", "salon-pb", "salon-pa", "ambiente", "barra"]) {
      await expect(box(page, id)).toBeVisible();
    }
    // Y el chip «Todas» queda activo (selección saneada a null).
    await expect(page.getByTestId("area-chip-todas")).toHaveAttribute("aria-pressed", "true");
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

    const header = box(page, "caja").getByTestId("area-toggle");
    await expect(header).toHaveAttribute("aria-expanded", "true");
    await expect(tarea(page, "caja-1")).toBeVisible();

    await header.click();
    await expect(header).toHaveAttribute("aria-expanded", "false");
    await expect(tarea(page, "caja-1")).toHaveCount(0);
    // Las otras áreas siguen abiertas.
    await expect(tarea(page, "spb-1")).toBeVisible();

    await page.reload();
    const headerTras = box(page, "caja").getByTestId("area-toggle");
    await expect(headerTras).toHaveAttribute("aria-expanded", "false");
    await expect(tarea(page, "caja-1")).toHaveCount(0);

    await headerTras.click();
    await expect(tarea(page, "caja-1")).toBeVisible();
  });

  test("S9: check de hoy persiste para el usuario y es independiente entre usuarios", async ({
    page,
  }) => {
    const api = await openTareas(page, "cuqui");
    await page.getByTestId("modo-dia").click();

    // spb-4 arranca sin marcar (diasHechos = 0).
    const check = tarea(page, "spb-4").locator(`[data-date="${HOY}"]`);
    await expect(check).toHaveAttribute("aria-checked", "false");

    await check.click();
    await expect(check).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("global-tareas")).toContainText("13/42 tareas");

    // Mismo usuario tras recargar: sigue marcado.
    await page.reload();
    await page.getByTestId("modo-dia").click();
    await expect(tarea(page, "spb-4").locator(`[data-date="${HOY}"]`)).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(page.getByTestId("global-tareas")).toContainText("13/42 tareas");

    // Otro usuario: su propio estado, sin el check de cuqui.
    await api.cambiarUsuario("otro");
    await page.reload();
    await expect(page.getByTestId("sidebar-user")).toContainText("otro");
    await page.getByTestId("modo-dia").click();
    await expect(tarea(page, "spb-4").locator(`[data-date="${HOY}"]`)).toHaveAttribute(
      "aria-checked",
      "false",
    );
    await expect(page.getByTestId("global-tareas")).toContainText("12/42 tareas");

    // Y cuqui conserva el suyo.
    await api.cambiarUsuario("cuqui");
    await page.reload();
    await expect(page.getByTestId("sidebar-user")).toContainText("cuqui");
    await page.getByTestId("modo-dia").click();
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

  test("Período: ‹ › mueven la semana o el día y la columna del período", async ({ page }) => {
    await openTareas(page);

    // Semana por defecto: 5 columnas Mié–Dom de la semana ISO de hoy.
    const labels = box(page, "caja").getByTestId("weekday-label");
    await expect(labels).toHaveCount(5);
    const antesTitulos = await labels.evaluateAll((els) =>
      els.map((e) => e.getAttribute("title")),
    );
    expect(antesTitulos).toEqual([
      "2026-12-16",
      "2026-12-17",
      "2026-12-18",
      "2026-12-19",
      "2026-12-20",
    ]);
    const marcado = await page
      .locator('[data-testid="task-caja-1"] [data-periodo="true"]')
      .getAttribute("data-date");
    expect(marcado).toBe(HOY);

    // Un check hecho hoy no se corre de fecha.
    const check = tarea(page, "spb-4").locator(`[data-date="${HOY}"]`);
    await check.click();
    await expect(check).toHaveAttribute("aria-checked", "true");

    // En semana, › avanza la semana completa (+7 días en cada columna).
    await page.getByRole("button", { name: "Semana siguiente" }).click();
    await expect(page.getByTestId("rango-semana")).toHaveText(
      "21/12 – 27/12 · Diciembre",
    );
    await expect(page.getByRole("heading", { name: "Semana 52" })).toBeVisible();
    const despues = await labels.evaluateAll((els) =>
      els.map((e) => e.getAttribute("title")),
    );
    expect(despues).toEqual([
      "2026-12-23",
      "2026-12-24",
      "2026-12-25",
      "2026-12-26",
      "2026-12-27",
    ]);
    await page.getByRole("button", { name: "Semana anterior" }).click();
    await expect(page.getByTestId("rango-semana")).toHaveText(
      "14/12 – 20/12 · Diciembre",
    );
    await expect(
      tarea(page, "spb-4").locator(`[data-date="${HOY}"]`),
    ).toHaveAttribute("aria-checked", "true");

    // Un chip de día pasa a Por día con una sola columna para esa fecha.
    await page.locator('[data-dia-chip][data-date="2026-12-17"]').click();
    await expect(page.getByTestId("modo-dia")).toHaveAttribute("aria-pressed", "true");
    await expect(labels).toHaveCount(1);
    await expect(labels).toHaveText("Jue");
    await expect(labels).toHaveAttribute("title", "2026-12-17");
    const marcadoJue = await page
      .locator('[data-testid="task-caja-1"] [data-periodo="true"]')
      .getAttribute("data-date");
    expect(marcadoJue).toBe("2026-12-17");

    // En día, › mueve un solo día.
    await page.getByRole("button", { name: "Día siguiente" }).click();
    await expect(labels).toHaveText("Vie");
    await expect(labels).toHaveAttribute("title", HOY);
    await expect(
      tarea(page, "spb-4").locator(`[data-date="${HOY}"]`),
    ).toHaveAttribute("aria-checked", "true");
    await page.getByRole("button", { name: "Día anterior" }).click();
    await expect(labels).toHaveAttribute("title", "2026-12-17");

    // El chip de día elige la fecha directa, pero los chips SÓLO existen
    // en Por semana (L7): se vuelve a Por semana y desde ahí salta.
    await page.getByTestId("modo-semana").click();
    await expect(labels).toHaveCount(5);
    await page.locator(`[data-dia-chip][data-date="${HOY}"]`).click();
    await expect(page.getByTestId("modo-dia")).toHaveAttribute("aria-pressed", "true");
    await expect(labels).toHaveText("Vie");
    await expect(labels).toHaveAttribute("title", HOY);
  });

  test("L11: el botón Hoy vuelve al período de la fecha actual", async ({ page }) => {
    await openTareas(page);

    await page.getByRole("button", { name: "Semana anterior" }).click();
    await expect(page.getByRole("heading", { name: "Semana 50" })).toBeVisible();

    await page.getByTestId("boton-hoy").click();
    await expect(page.getByRole("heading", { name: "Semana 51" })).toBeVisible();
    await expect(page.getByTestId("rango-semana")).toHaveText("14/12 – 20/12 · Diciembre");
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

  // --- T5 (S13/S14-wiring): panel contra la API real ---

  const AREAS_API: AreaApi[] = [
    {
      id: 10,
      nombre: "Cocina",
      color: "#e54666",
      orden: 0,
      tareas: [
        { id: 101, area_id: 10, nombre: "Prender horno", resp: "Cuqui", orden: 0 },
        { id: 102, area_id: 10, nombre: "Revisar heladera", resp: null, orden: 1 },
      ],
    },
    {
      id: 20,
      nombre: "Depósito",
      color: "#0eb39e",
      orden: 1,
      tareas: [
        { id: 201, area_id: 20, nombre: "Contar cajas", resp: null, orden: 0 },
      ],
    },
  ];

  test("API: el panel muestra áreas y tareas de la API (no las del demo)", async ({ page }) => {
    await openTareas(page, "cuqui", { tareas: { areas: AREAS_API } });

    await expect(page.locator("[data-area-chip]")).toHaveCount(2);
    await expect(chip(page, "10")).toContainText("Cocina");
    await expect(chip(page, "20")).toContainText("Depósito");
    await expect(page.getByTestId("task-101")).toContainText("Prender horno");
    await expect(page.getByTestId("task-201")).toContainText("Contar cajas");
    await expect(page.getByTestId("global-tareas")).toContainText("0/15 tareas");
    await expect(box(page, "caja")).toHaveCount(0);
  });

  test("API: togglear un check hace PUT y el estado viene de GET /checks", async ({ page }) => {
    const api = await openTareas(page, "cuqui", { tareas: { areas: AREAS_API } });
    await page.getByTestId("modo-dia").click();

    const check = tarea(page, "101").locator(`[data-date="${HOY}"]`);
    await expect(check).toHaveAttribute("aria-checked", "false");
    await check.click();
    await expect(check).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("global-tareas")).toContainText("1/3 tareas");

    const put = api.estado!.requests.find(
      (r) => r.method === "PUT" && r.path === `/checks/101/${HOY}`,
    );
    expect(put).toBeTruthy();
    expect(put!.body).toEqual({ hecho: true });

    // Recarga: el estado sale del GET /checks del servidor.
    await page.reload();
    await page.getByTestId("modo-dia").click();
    await expect(tarea(page, "101").locator(`[data-date="${HOY}"]`)).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(page.getByTestId("global-tareas")).toContainText("1/3 tareas");

    // Mover el período a otra ventana vuelve a consultar /checks.
    const antes = api.estado!.requests.filter((r) => r.method === "GET" && r.path === "/checks").length;
    await page.getByRole("button", { name: "Día siguiente" }).click();
    await expect
      .poll(
        () =>
          api.estado!.requests.filter((r) => r.method === "GET" && r.path === "/checks").length,
      )
      .toBeGreaterThan(antes);
  });

  test("Fallback: si /api/tareas devuelve 404, el panel usa los datos demo", async ({ page }) => {
    await openTareas(page, "cuqui", { tareas: "404" });
    await page.getByTestId("modo-dia").click();

    // Demo = sólo lectura: sin botón de edición ni affordances inline.
    await expect(page.getByRole("button", { name: /Editar listado/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Crear nueva área" })).toHaveCount(0);

    await expect(page.locator("[data-area-chip]")).toHaveCount(5);
    await expect(page.getByTestId("task-caja-1")).toBeVisible();
    await expect(page.getByTestId("global-tareas")).toContainText("12/42 tareas");

    // El check demo se guarda en localStorage como antes.
    const check = tarea(page, "spb-4").locator(`[data-date="${HOY}"]`);
    await check.click();
    await expect(check).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("global-tareas")).toContainText("13/42 tareas");
    await page.reload();
    await page.getByTestId("modo-dia").click();
    await expect(tarea(page, "spb-4").locator(`[data-date="${HOY}"]`)).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(page.getByTestId("global-tareas")).toContainText("13/42 tareas");
  });

  test("S13/S22: Editar listado está habilitado sólo para admins y activa el modo inline", async ({ page }) => {
    await openTareas(page, "cuqui", {
      isAdmin: false,
      tareas: { areas: AREAS_API },
    });
    const botonNoAdmin = page.getByRole("button", { name: /Editar listado/ });
    await expect(botonNoAdmin).toBeDisabled();
    await expect(botonNoAdmin).toHaveAttribute("title", "Solo administradores");
    await expect(botonNoAdmin).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByRole("button", { name: "Crear nueva área" })).toHaveCount(0);

    await page.reload();
    // Mismo usuario pero admin (la app lee is_admin de /api/auth/me).
    await page.route("**/api/auth/me*", (route) =>
      route.fulfill({ json: { username: "cuqui", is_admin: true } }),
    );
    await page.reload();
    const botonAdmin = page.getByRole("button", { name: /Editar listado/ });
    await expect(botonAdmin).toBeEnabled();
    await expect(botonAdmin).toHaveAttribute("aria-pressed", "false");
    await botonAdmin.click();
    await expect(botonAdmin).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Crear nueva área" })).toHaveCount(2);
    await expect(page.getByRole("button", { name: /Renombrar área Cocina/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Eliminar tarea Prender horno" })).toBeVisible();
  });

  test("S13: flechas reordenan por usuario y persisten tras recargar", async ({ page }) => {
    const tresAreas: AreaApi[] = [
      AREAS_API[0],
      AREAS_API[1],
      {
        id: 30,
        nombre: "Barra",
        color: "#2781f6",
        orden: 2,
        tareas: [{ id: 301, area_id: 30, nombre: "Revisar barra", resp: null, orden: 0 }],
      },
    ];
    const api = await openTareas(page, "cuqui", { tareas: { areas: tresAreas } });

    const idsChips = () =>
      page
        .locator("[data-area-chip]")
        .evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
    const idsBoxes = () =>
      page
        .locator("[data-area-box]")
        .evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
    expect(await idsChips()).toEqual(["area-chip-10", "area-chip-20", "area-chip-30"]);
    expect(await idsBoxes()).toEqual(["area-box-10", "area-box-20", "area-box-30"]);

    await page.getByRole("button", { name: "Subir Depósito", exact: true }).click();
    expect(await idsChips()).toEqual(["area-chip-20", "area-chip-10", "area-chip-30"]);
    expect(await idsBoxes()).toEqual(["area-box-20", "area-box-10", "area-box-30"]);
    const guardado = await page.evaluate(() =>
      localStorage.getItem("losco.tareas.orden.cuqui"),
    );
    expect(JSON.parse(guardado!)).toEqual(["20", "10", "30"]);

    // Persiste al recargar para el mismo usuario.
    await page.reload();
    await expect(page.locator("[data-area-box]")).toHaveCount(3);
    expect(await idsBoxes()).toEqual(["area-box-20", "area-box-10", "area-box-30"]);

    // Otro usuario conserva el orden global de la API.
    await api.cambiarUsuario("otro");
    await page.reload();
    await expect(page.locator("[data-area-box]")).toHaveCount(3);
    expect(await idsBoxes()).toEqual(["area-box-10", "area-box-20", "area-box-30"]);

    // Ids desconocidos guardados no rompen el render.
    await page.evaluate(() =>
      localStorage.setItem("losco.tareas.orden.otro", JSON.stringify(["999", "30", "borrada"])),
    );
    await page.reload();
    await expect(page.locator("[data-area-box]")).toHaveCount(3);
    expect(await idsBoxes()).toEqual(["area-box-30", "area-box-10", "area-box-20"]);
  });

  test("S22/S23/S24/S13: edición inline crea/renombra/borra áreas y tareas con 409 inline", async ({
    page,
  }) => {
    await openTareas(page, "cuqui", {
      isAdmin: true,
      tareas: {
        areas: [
          {
            id: 10,
            nombre: "Caja",
            color: "#e54666",
            orden: 0,
            tareas: [
              { id: 101, area_id: 10, nombre: "Abrir caja", resp: "Cuqui", orden: 0 },
            ],
          },
        ],
        personas: [{ id: 1, nombre: "Cuqui" }],
      },
    });

    const toggle = page.getByRole("button", { name: /Editar listado/ });
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // 409 al borrar un área con tareas: mensaje inline junto al header,
    // sin diálogo.
    await page.getByRole("button", { name: "Eliminar área Caja" }).click();
    const caja = box(page, "10");
    await expect(caja.getByTestId("area-error-10")).toContainText("tiene 1 tarea");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(box(page, "10")).toBeVisible();

    // S23: Cancelar con Escape restaura la tira «+ Crear nueva área».
    await page.getByRole("button", { name: "Crear nueva área" }).click();
    const inputArea = page.getByLabel("Nombre de la nueva área");
    await expect(inputArea).toBeVisible();
    await inputArea.fill("Descartada");
    await inputArea.press("Escape");
    await expect(inputArea).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Crear nueva área" })).toBeVisible();

    // S23: alta de área sin color → bullet con la paleta rotativa por
    // posición (Caja ocupa el índice 0; Terraza nace en el índice 1).
    await page.getByRole("button", { name: "Crear nueva área" }).click();
    await page.getByLabel("Nombre de la nueva área").fill("Terraza");
    await page.getByLabel("Nombre de la nueva área").press("Enter");
    const terraza = page.locator('[data-area-box]').filter({ hasText: "Terraza" });
    await expect(terraza).toBeVisible();
    await expect(page.getByRole("button", { name: "Crear nueva área" })).toHaveCount(2);
    const bullet = terraza.getByTestId("area-box-bullet");
    expect(await bullet.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
      "rgb(14, 179, 158)",
    );
    // S24: «+ Nueva tarea» dentro de la caja: nombre + resp + ✓.
    await terraza.getByRole("button", { name: "+ Nueva tarea" }).click();
    const inputTarea = terraza.getByLabel("Nueva tarea en Terraza", { exact: true });
    await expect(inputTarea).toBeVisible();
    await inputTarea.fill("Barrer terraza");
    await terraza
      .getByLabel("Responsable de la nueva tarea en Terraza", { exact: true })
      .selectOption("Cuqui");
    await terraza.getByRole("button", { name: "Confirmar nueva tarea en Terraza" }).click();
    const tareaNueva = terraza
      .locator('[data-testid^="task-"]')
      .filter({ hasText: "Barrer terraza" });
    await expect(tareaNueva).toBeVisible();
    await expect(tareaNueva).toContainText("Cuqui");

    // Renombrar tarea inline (Enter confirma).
    await tareaNueva.getByRole("button", { name: "Renombrar tarea Barrer terraza" }).click();
    const inputRenombreTarea = terraza.getByLabel("Nombre de la tarea Barrer terraza", { exact: true });
    await inputRenombreTarea.fill("Barrer y baldear terraza");
    await inputRenombreTarea.press("Enter");
    const tareaRenombrada = terraza
      .locator('[data-testid^="task-"]')
      .filter({ hasText: "Barrer y baldear terraza" });
    await expect(tareaRenombrada).toBeVisible();

    // Eliminar tarea sin eventos.
    await tareaRenombrada
      .getByRole("button", { name: "Eliminar tarea Barrer y baldear terraza" })
      .click();
    await expect(tareaRenombrada).toHaveCount(0);
    await expect(terraza.locator('[data-testid^="task-"]')).toHaveCount(0);

    // Renombrar área inline (✓ confirma).
    await terraza.getByRole("button", { name: "Renombrar área Terraza" }).click();
    const inputRenombreArea = page.getByLabel("Nombre del área Terraza", { exact: true });
    await inputRenombreArea.fill("Terraza Norte");
    await page.getByRole("button", { name: "Guardar nombre del área Terraza" }).click();
    const terrazaNorte = page.locator('[data-area-box]').filter({ hasText: "Terraza Norte" });
    await expect(terrazaNorte).toBeVisible();
    await expect(page.getByRole("button", { name: "Renombrar área Terraza Norte" })).toBeVisible();

    // Eliminar el área ahora vacía.
    await terrazaNorte.getByRole("button", { name: "Eliminar área Terraza Norte" }).click();
    await expect(page.getByRole("button", { name: "Eliminar área Terraza Norte" })).toHaveCount(0);
    await expect(box(page, "10")).toBeVisible();
  });

  test("L11: el responsable de una tarea existente se cambia inline en modo edición", async ({ page }) => {
    await openTareas(page, "cuqui", {
      isAdmin: true,
      tareas: {
        areas: [
          {
            id: 10,
            nombre: "Caja",
            color: "#e54666",
            orden: 0,
            tareas: [{ id: 101, area_id: 10, nombre: "Abrir caja", resp: "Cuqui", orden: 0 }],
          },
        ],
        personas: [{ id: 1, nombre: "Cuqui" }, { id: 2, nombre: "Valen" }],
      },
    });
    await page.getByRole("button", { name: /Editar listado/ }).click();

    const fila = tarea(page, "101");
    const select = fila.getByLabel("Responsable de Abrir caja");
    await expect(select).toBeVisible();
    await expect(select).toHaveValue("Cuqui");

    // Cambiar a Valen: PATCH + refetch — el value del select refleja
    // la tarea actualizada (las opciones contienen todos los nombres).
    await select.selectOption("Valen");
    await expect(select).toHaveValue("Valen");
    await expect(fila).toContainText("Valen");
  });

  test("L11: el filtro de encargado muestra sólo sus tareas y persiste por usuario", async ({ page }) => {
    await openTareas(page, "cuqui", {
      tareas: {
        areas: [
          {
            id: 10,
            nombre: "Caja",
            color: "#e54666",
            orden: 0,
            tareas: [
              { id: 101, area_id: 10, nombre: "Tarea de Cuqui", resp: "Cuqui", orden: 0 },
              { id: 102, area_id: 10, nombre: "Tarea de Valen", resp: "Valen", orden: 1 },
            ],
          },
        ],
        personas: [{ id: 1, nombre: "Cuqui" }, { id: 2, nombre: "Valen" }],
      },
    });

    const filtro = page.getByTestId("filtro-encargado");
    await expect(filtro).toBeEnabled();
    // Todos por defecto: se ven las dos tareas.
    await expect(tarea(page, "101")).toBeVisible();
    await expect(tarea(page, "102")).toBeVisible();

    // Filtrar por Valen: sólo sus tareas.
    await filtro.selectOption("Valen");
    await expect(tarea(page, "102")).toBeVisible();
    await expect(tarea(page, "101")).toHaveCount(0);

    // Preferencia por usuario: persiste tras recargar.
    await page.reload();
    await expect(page.getByTestId("filtro-encargado")).toHaveValue("Valen");
    await expect(tarea(page, "101")).toHaveCount(0);

    // Volver a Todos restaura la planilla completa.
    await page.getByTestId("filtro-encargado").selectOption("");
    await expect(tarea(page, "101")).toBeVisible();
  });

  /** Mock del prototipo: 5 áreas, 42 tareas y 12 checks en HOY
   * (Caja 5, Salón PB 3, Ambiente 4), como la semilla del backend. */
  function prototipoSeed(): { areas: AreaApi[]; checks: CheckApi[] } {
    const defs = [
      { id: 1, nombre: "Caja", color: "#e54666", orden: 0, cantidad: 5, hechos: 5 },
      { id: 2, nombre: "Salón PB", color: "#0eb39e", orden: 1, cantidad: 16, hechos: 3 },
      { id: 3, nombre: "Salón PA", color: "#7eb6ff", orden: 2, cantidad: 6, hechos: 0 },
      { id: 4, nombre: "Ambiente", color: "#ffd60a", orden: 3, cantidad: 6, hechos: 4 },
      { id: 5, nombre: "Barra", color: "#2781f6", orden: 4, cantidad: 9, hechos: 0 },
    ];
    let tareaId = 100;
    const checks: CheckApi[] = [];
    const areas: AreaApi[] = defs.map((d) => {
      const tareas: TareaApi[] = Array.from({ length: d.cantidad }, (_, i) => {
        const id = ++tareaId;
        if (i < d.hechos) {
          checks.push({
            tarea_id: id,
            fecha: HOY,
            hecho: true,
            actualizado_por: "cuqui",
          });
        }
        return {
          id,
          area_id: d.id,
          nombre: `${d.nombre} tarea ${i + 1}`,
          resp: i === 0 ? "Cuqui" : null,
          orden: i,
        };
      });
      return {
        id: d.id,
        nombre: d.nombre,
        color: d.color,
        orden: d.orden,
        tareas,
      };
    });
    return { areas, checks };
  }

  test("Control: Período Semana, modos, chips de días, contador y Encargado", async ({ page }) => {
    await openTareas(page, "cuqui", { tareas: prototipoSeed() });

    // Cuadrante Período: eyebrow, semana ISO y rango legible.
    await expect(page.getByText("Período", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Semana 51" })).toBeVisible();
    await expect(page.getByTestId("rango-semana")).toHaveText(
      "14/12 – 20/12 · Diciembre",
    );

    // Por semana activo por defecto; Por mes deshabilitado con su aviso.
    const btnDia = page.getByTestId("modo-dia");
    const btnSemana = page.getByTestId("modo-semana");
    const btnMes = page.getByTestId("modo-mes");
    await expect(btnSemana).toHaveAttribute("aria-pressed", "true");
    await expect(btnDia).toHaveAttribute("aria-pressed", "false");
    await expect(btnMes).toBeDisabled();
    await expect(btnMes).toHaveAttribute("title", "Próximamente");

    // Chips de días: los 5 días laborables Mié–Dom; hoy (Vie) destacado.
    const chipsDia = page.locator("[data-dia-chip]");
    await expect(chipsDia).toHaveCount(5);
    expect(await chipsDia.allTextContents()).toEqual(["Mié", "Jue", "Vie", "Sáb", "Dom"]);
    const chipHoy = page.locator(`[data-dia-chip][data-date="${HOY}"]`);
    await expect(chipHoy).toHaveAttribute("aria-pressed", "true");
    await expect(chipHoy).toHaveClass(/bg-brand\/10/);

    // S17/S18/S19 (L9): modo, días y áreas usan la tira de Reservas
    // (losco-strip con chips individuales redondeados, activo con brand).
    await expect(btnSemana).toHaveClass(/border-brand\/35/);
    await expect(btnSemana).toHaveClass(/bg-brand\/10/);
    await expect(page.locator('[aria-label="Días laborables"]')).toHaveClass(/losco-strip/);
    await expect(page.locator('[aria-label="Días laborables"]')).toHaveClass(/rounded/);
    // El selector de áreas es la tira de Reservas (losco-strip con chips
    // individuales), no la variante con divisores.
    await expect(page.locator('[aria-label="Selector de áreas"]')).toHaveClass(/losco-strip/);
    await expect(page.locator('[aria-label="Selector de áreas"]')).toHaveClass(/rounded/);
    // Los chips de día también son 4px, como los de Reservas.
    expect(await chipHoy.evaluate((el) => getComputedStyle(el).borderRadius)).toBe("4px");
    // El chip de área es idéntico al de Reservas: 4px de radio.
    expect(await chip(page, "1").evaluate((el) => getComputedStyle(el).borderRadius)).toBe("4px");

    // S21.1: flechas ‹ › con el mismo botón bordeado que Reservas.
    const semanaSiguiente = page.getByRole("button", { name: "Semana siguiente" });
    await expect(semanaSiguiente).toHaveClass(/border/);
    await expect(semanaSiguiente).toHaveClass(/border-line/);
    await expect(semanaSiguiente).toHaveClass(/px-2/);
    await expect(semanaSiguiente.locator("svg")).toHaveClass(/h-3\.5/);

    // Contador grande: 12 checks / (42 tareas × 5 días) en Por semana.
    await expect(page.getByTestId("global-tareas")).toContainText("12/210 tareas");
    // S20/L11: la barra es idéntica a la de Reservas — pista h-2 (8px)
    // rounded-sm, segmentos por área con gap-0.5 (2px) y radios de 2px.
    const barra = page.getByTestId("progress-bar");
    await expect(barra).toBeVisible();
    await expect(page.locator('[role="img"][aria-label="Progreso por área"]')).toHaveCount(1);
    expect(await barra.evaluate((el) => Math.round(el.getBoundingClientRect().height))).toBe(8);
    const geo = await barra.evaluate((el) => {
      const pista = el.getBoundingClientRect();
      const segs = Array.from(el.querySelectorAll("[data-progress-segment]")).map((s) => {
        const r = s.getBoundingClientRect();
        return { left: r.left, right: r.right, width: r.width, radius: getComputedStyle(s).borderRadius };
      });
      return { ancho: pista.width, segs, radius: getComputedStyle(el).borderRadius };
    });
    expect(geo.radius).toBe("4px");
    expect(geo.segs.length).toBeGreaterThan(0);
    for (let i = 0; i < geo.segs.length; i++) {
      expect(geo.segs[i].radius).toBe("4px");
      if (i > 0) expect(Math.abs(geo.segs[i].left - geo.segs[i - 1].right)).toBeLessThanOrEqual(3);
    }
    const anchoHecho = geo.segs.reduce((acc, s) => acc + s.width, 0);
    expect(anchoHecho / geo.ancho).toBeCloseTo(12 / 210, 2);
    // L11: el Encargado es un filtro funcional — select con Todos por
    // defecto (las opciones salen de las personas configuradas).
    const encargado = page.getByTestId("filtro-encargado");
    await expect(encargado).toBeEnabled();
    await expect(encargado).toHaveValue("");

    // ‹ › en Por semana mueve el rango una semana completa.
    await page.getByRole("button", { name: "Semana siguiente" }).click();
    await expect(page.getByTestId("rango-semana")).toHaveText(
      "21/12 – 27/12 · Diciembre",
    );
    await expect(page.getByRole("heading", { name: "Semana 52" })).toBeVisible();
    await page.getByRole("button", { name: "Semana anterior" }).click();
    await expect(page.getByTestId("rango-semana")).toHaveText(
      "14/12 – 20/12 · Diciembre",
    );

    // Clic en un chip de día cambia a Por día: 1 columna y 12/42.
    await chipHoy.click();
    await expect(btnDia).toHaveAttribute("aria-pressed", "true");
    await expect(btnSemana).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("global-tareas")).toContainText("12/42 tareas");
    await expect(box(page, "1").getByTestId("weekday-label")).toHaveCount(1);
    await expect(box(page, "1").getByTestId("weekday-label")).toHaveText("Vie");
  });
});
