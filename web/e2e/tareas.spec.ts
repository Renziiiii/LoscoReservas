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
    await expect(page.getByTestId("global-tareas")).toContainText("0/3 tareas");
    await expect(box(page, "caja")).toHaveCount(0);
  });

  test("API: togglear un check hace PUT y el estado viene de GET /checks", async ({ page }) => {
    const api = await openTareas(page, "cuqui", { tareas: { areas: AREAS_API } });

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

    await expect(page.locator("[data-area-chip]")).toHaveCount(5);
    await expect(page.getByTestId("task-caja-1")).toBeVisible();
    await expect(page.getByTestId("global-tareas")).toContainText("12/42 tareas");

    // El check demo se guarda en localStorage como antes.
    const check = tarea(page, "spb-4").locator(`[data-date="${HOY}"]`);
    await check.click();
    await expect(check).toHaveAttribute("aria-checked", "true");
    await page.reload();
    await expect(tarea(page, "spb-4").locator(`[data-date="${HOY}"]`)).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  test("S13: Editar listado está habilitado sólo para admins", async ({ page }) => {
    await openTareas(page, "cuqui", {
      isAdmin: false,
      tareas: { areas: AREAS_API },
    });
    const botonNoAdmin = page.getByRole("button", { name: /Editar listado/ });
    await expect(botonNoAdmin).toBeDisabled();
    await expect(botonNoAdmin).toHaveAttribute("title", "Solo administradores");

    await page.reload();
    // Mismo usuario pero admin (la app lee is_admin de /api/auth/me).
    await page.route("**/api/auth/me*", (route) =>
      route.fulfill({ json: { username: "cuqui", is_admin: true } }),
    );
    await page.reload();
    const botonAdmin = page.getByRole("button", { name: /Editar listado/ });
    await expect(botonAdmin).toBeEnabled();
    await botonAdmin.click();
    await expect(page.getByRole("dialog", { name: "Editar listado" })).toBeVisible();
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

  test("S13: diálogo admin agrega/renombra/borra áreas y tareas y muestra 409 inline", async ({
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

    await page.getByRole("button", { name: /Editar listado/ }).click();
    const dialog = page.getByRole("dialog", { name: "Editar listado" });
    await expect(dialog).toBeVisible();

    // 409 al borrar un área con tareas: mensaje inline, no crash.
    await dialog.getByRole("button", { name: "Eliminar área Caja" }).click();
    await expect(dialog).toContainText("tiene 1 tarea");

    // Alta de área con color de la paleta.
    await dialog.getByLabel("Nombre del área nueva").fill("Terraza");
    await dialog.getByRole("button", { name: "Color #0EB39E" }).click();
    await dialog.getByRole("button", { name: "Agregar área" }).click();
    await expect(dialog.getByLabel("Nombre del área nueva")).toHaveValue("");
    await expect(dialog.locator('[data-testid^="edit-area-"]')).toHaveCount(2);
    const terraza = dialog.locator('[data-testid^="edit-area-"]').last();
    await expect(terraza.locator('input[type="text"]').first()).toHaveValue("Terraza");

    // Alta de tarea dentro del área nueva, con responsable de personas.
    await dialog.getByLabel("Nueva tarea en Terraza", { exact: true }).fill("Barrer terraza");
    await dialog.getByLabel("Responsable de la nueva tarea en Terraza", { exact: true }).selectOption("Cuqui");
    await dialog.getByRole("button", { name: "Agregar tarea en Terraza" }).click();
    await expect(dialog.locator('[data-testid^="edit-tarea-"]')).toHaveCount(2);
    const tareaNueva = dialog.locator('[data-testid^="edit-tarea-"]').last();
    await expect(tareaNueva.locator('input[type="text"]').first()).toHaveValue("Barrer terraza");
    await expect(tareaNueva.locator('select').first()).toHaveValue("Cuqui");

    // Renombrar y eliminar una tarea sin eventos.
    const inputNombreTarea = tareaNueva.locator('input[type="text"]').first();
    await inputNombreTarea.fill("Barrer y baldear terraza");
    await tareaNueva.getByRole("button", { name: /Guardar tarea/ }).click();
    await expect(tareaNueva.locator('input[type="text"]').first()).toHaveValue(
      "Barrer y baldear terraza",
    );
    await tareaNueva.getByRole("button", { name: /Eliminar tarea/ }).click();
    await expect(dialog.locator('[data-testid^="edit-tarea-"]')).toHaveCount(1);

    // Renombrar y eliminar el área (ahora vacía).
    const areaTerraza = dialog.locator('[data-testid^="edit-area-"]').last();
    const inputNombreArea = areaTerraza.locator('input[type="text"]').first();
    await inputNombreArea.fill("Terraza Norte");
    await areaTerraza.getByRole("button", { name: /Guardar área/ }).click();
    await expect(areaTerraza.locator('input[type="text"]').first()).toHaveValue("Terraza Norte");
    await dialog.getByRole("button", { name: "Eliminar área Terraza Norte" }).click();
    await expect(dialog.locator('[data-testid^="edit-area-"]')).toHaveCount(1);
  });
});
