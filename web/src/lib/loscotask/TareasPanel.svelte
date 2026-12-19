<script lang="ts">
  /**
   * Panel de Tareas (loscotask T3/T5): cuadrante de control (Período +
   * Tareas por área con chips y barra segmentada), fila de acciones y la
   * planilla de AreaBox/TaskRow.
   *
   * T5: si la API responde, áreas/checks vienen del servidor (S14) y el
   * orden de áreas es preferencia por usuario (S13). Si la API no está
   * (401/404/red), cae al demo local como en T3. S8/S9: selección,
   * colapsos y observaciones siguen por usuario en localStorage.
   */
  import { onMount, untrack } from "svelte";
  import { AREAS_DEMO, PALETA_AREAS, type AreaDemo, type TareaDemo } from "./demo";
  import {
    detalleError,
    type ApiArea,
    type ApiCheck,
    type ApiPersona,
  } from "./api";
  import AreaBox from "./AreaBox.svelte";
  import { ocurre } from "./rrule";

  interface Props {
    usuario: string | null;
    isAdmin?: boolean;
    editando?: boolean;
    onToggleEdicion?: () => void;
  }
  let {
    usuario,
    isAdmin = false,
    editando = false,
    onToggleEdicion = () => {},
  }: Props = $props();

  function pad(n: number): string {
    return String(n).padStart(2, "0");
  }

  function hoyISO(): string {
    return new Date().toLocaleDateString("sv");
  }

  function partes(f: string): [number, number, number] {
    const [a, m, d] = f.split("-").map(Number) as unknown as [number, number, number];
    return [a, m, d];
  }

  function isoMasDias(iso: string, delta: number): string {
    const [a, m, d] = partes(iso);
    const f = new Date(a, m - 1, d + delta);
    return `${f.getFullYear()}-${pad(f.getMonth() + 1)}-${pad(f.getDate())}`;
  }

  const ETIQUETAS_DIA = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
  const MESES = [
    "Enero",
    "Febrero",
    "Marzo",
    "Abril",
    "Mayo",
    "Junio",
    "Julio",
    "Agosto",
    "Septiembre",
    "Octubre",
    "Noviembre",
    "Diciembre",
  ];
  type Modo = "dia" | "semana" | "mes";
  type Dia = { iso: string; etiqueta: string };

  function aFecha(iso: string): Date {
    const [a, m, d] = partes(iso);
    return new Date(a, m - 1, d);
  }

  function fechaAISO(f: Date): string {
    return `${f.getFullYear()}-${pad(f.getMonth() + 1)}-${pad(f.getDate())}`;
  }

  function indiceDia(iso: string): number {
    return aFecha(iso).getDay();
  }

  function lunesDeSemana(iso: string): string {
    const dow = (indiceDia(iso) + 6) % 7; // Lunes = 0 … Domingo = 6
    return isoMasDias(iso, -dow);
  }

  function numeroSemanaISO(iso: string): number {
    const f = aFecha(iso);
    const d = new Date(Date.UTC(f.getFullYear(), f.getMonth(), f.getDate()));
    const dow = (d.getUTCDay() + 6) % 7;
    d.setUTCDate(d.getUTCDate() - dow + 3); // jueves identifica la semana ISO
    const anio = d.getUTCFullYear();
    const juevesEnero4 = new Date(Date.UTC(anio, 0, 4));
    const dow4 = (juevesEnero4.getUTCDay() + 6) % 7;
    juevesEnero4.setUTCDate(juevesEnero4.getUTCDate() - dow4 + 3);
    return (
      1 +
      Math.round(
        (d.getTime() - juevesEnero4.getTime()) / (7 * 24 * 3600 * 1000),
      )
    );
  }

  let fecha = $state(hoyISO());
  let modo = $state<Modo>("semana");
  /** null = "Todas" (sin filtro); array = sólo esas áreas visibles. */
  let seleccion = $state<string[] | null>(null);
  let colapsadas = $state<string[]>([]);
  /** Orden preferido por el usuario (ids en string); preferencia, no rol. */
  let ordenAreas = $state<string[]>([]);
  /** Observaciones por tareaId (overrides por usuario). */
  let obs = $state<Record<string, string>>({});
  let soloPendientes = $state(false);
  let personas = $state<ApiPersona[]>([]);
  /** L11: filtro por encargado (resp); null = todos. Preferencia por usuario. */
  let encargadoFiltro = $state<string | null>(null);

  // --- fuente de datos: API o demo fallback ---
  let modoApi = $state(false);
  let apiAreas = $state<ApiArea[]>([]);
  let checksApi = $state<Record<string, boolean>>({});
  let checksDemo = $state<Record<string, boolean>>({});
  let checksSeq = 0;

  function obsDemoBase(): Record<string, string> {
    const mapa: Record<string, string> = {};
    for (const a of AREAS_DEMO) for (const t of a.tareas) mapa[t.id] = t.obs;
    return mapa;
  }

  function leer(clave: string): unknown {
    try {
      const raw = localStorage.getItem(clave);
      if (raw == null) return undefined;
      return JSON.parse(raw);
    } catch {
      return undefined;
    }
  }

  function guardar(clave: string, valor: unknown): void {
    try {
      localStorage.setItem(clave, JSON.stringify(valor));
    } catch {
      // sin localStorage disponible: el panel funciona igual en memoria
    }
  }

  function sufijo(): string {
    return usuario ?? "anon";
  }

  function claveSeleccion(s = sufijo()): string {
    return `losco.tareas.seleccion.${s}`;
  }
  function claveColapsadas(s = sufijo()): string {
    return `losco.tareas.colapsadas.${s}`;
  }
  function claveOrden(s = sufijo()): string {
    return `losco.tareas.orden.${s}`;
  }
  function claveChecks(s = sufijo()): string {
    return `losco.tareas.checks.${s}`;
  }
  function claveObs(s = sufijo()): string {
    return `losco.tareas.obs.${s}`;
  }

  function cargar(suf: string): void {
    const sel = leer(claveSeleccion(suf));
    seleccion = Array.isArray(sel)
      ? sel.filter((x): x is string => typeof x === "string")
      : null;

    const col = leer(claveColapsadas(suf));
    colapsadas = Array.isArray(col)
      ? col.filter((x): x is string => typeof x === "string")
      : [];

    const ord = leer(claveOrden(suf));
    ordenAreas = Array.isArray(ord)
      ? ord.filter((x): x is string => typeof x === "string")
      : [];

    const ch = leer(claveChecks(suf));
    checksDemo =
      ch && typeof ch === "object" && !Array.isArray(ch)
        ? { ...(ch as Record<string, boolean>) }
        : {};

    const ob = leer(claveObs(suf));
    obs = {
      ...obsDemoBase(),
      ...(ob && typeof ob === "object" && !Array.isArray(ob)
        ? (ob as Record<string, string>)
        : {}),
    };

    // L11: el filtro de encargado también vive por usuario.
    const enc = leer(claveEncargado(suf));
    encargadoFiltro = typeof enc === "string" && enc ? enc : null;

    // L12: la vista (Por día/Por semana) se recuerda por usuario.
    const v = leer(claveModo(suf));
    modo = v === "dia" ? "dia" : "semana";
  }

  // Cargar al montar y cada vez que llega/cambia el username de la sesión.
  $effect(() => {
    const suf = usuario ?? "anon";
    untrack(() => cargar(suf));
  });

  // --- datos de la API ---

  function mapearAreaApi(a: ApiArea, indice: number): AreaDemo {
    return {
      id: String(a.id),
      nombre: a.nombre,
      color: a.color ?? PALETA_AREAS[indice % PALETA_AREAS.length],
      tareas: (a.tareas ?? []).map((t) => ({
        id: String(t.id),
        nombre: t.nombre,
        resp: t.resp,
        obs: "",
        diasHechos: 0,
        rrule: t.rrule ?? null,
      })),
    };
  }

  function rangoChecks(fechaRef: string, modoRef: Modo): [string, string] {
    if (modoRef === "dia") return [fechaRef, fechaRef];
    const lunes = lunesDeSemana(fechaRef);
    return [lunes, isoMasDias(lunes, 6)];
  }

  async function cargarChecks(
    fechaRef = fecha,
    modoRef: Modo = modo,
  ): Promise<void> {
    const seq = ++checksSeq;
    const [desde, hasta] = rangoChecks(fechaRef, modoRef);
    try {
      const res = await fetch(
        `/api/tareas/checks?desde=${desde}&hasta=${hasta}`,
      );
      if (!res.ok) return;
      const data = (await res.json()) as unknown;
      if (!Array.isArray(data) || seq !== checksSeq || !modoApi) return;
      const mapa: Record<string, boolean> = {};
      for (const item of data as ApiCheck[]) {
        if (
          item &&
          typeof item.tarea_id === "number" &&
          typeof item.fecha === "string"
        ) {
          mapa[`${item.tarea_id}|${item.fecha}`] = Boolean(item.hecho);
        }
      }
      checksApi = mapa;
    } catch {
      // sin conexión: se conserva el último mapa conocido
    }
  }

  async function cargarAreasApi(): Promise<void> {
    try {
      const res = await fetch("/api/tareas/areas");
      if (!res.ok) return;
      const data = (await res.json()) as unknown;
      if (!Array.isArray(data)) return;
      apiAreas = data as ApiArea[];
      modoApi = true;
      await cargarChecks();
    } catch {
      modoApi = false;
      apiAreas = [];
    }
  }

  async function recargarAreas(): Promise<void> {
    try {
      const res = await fetch("/api/tareas/areas");
      if (!res.ok) return;
      const data = (await res.json()) as unknown;
      if (!Array.isArray(data)) return;
      apiAreas = data as ApiArea[];
      modoApi = true;
      await cargarChecks();
    } catch {
      // se conserva lo último cargado
    }
  }

  async function cargarPersonas(): Promise<void> {
    try {
      const res = await fetch("/api/tareas/personas");
      if (!res.ok) return;
      const data = (await res.json()) as unknown;
      if (Array.isArray(data)) personas = data as ApiPersona[];
    } catch {
      // sin API: el select de responsable queda sólo con "Sin responsable"
    }
  }

  onMount(() => {
    void cargarAreasApi();
    void cargarPersonas();
  });

  // Al mover el período, cambiar de modo o pasar a modo API se refrescan los checks.
  $effect(() => {
    const f = fecha;
    const m = modo;
    if (!modoApi) return;
    untrack(() => {
      void cargarChecks(f, m);
    });
  });

  // --- orden por usuario (S13) ---

  function aplicarOrden(base: AreaDemo[], ids: string[]): AreaDemo[] {
    const porId = new Map(base.map((a) => [a.id, a]));
    const vistas = new Set<string>();
    const resultado: AreaDemo[] = [];
    for (const id of ids) {
      const area = porId.get(id);
      if (area && !vistas.has(id)) {
        resultado.push(area);
        vistas.add(id);
      }
    }
    for (const area of base) {
      if (!vistas.has(area.id)) resultado.push(area);
    }
    return resultado;
  }

  let areasBase: AreaDemo[] = $derived.by(() =>
    modoApi ? apiAreas.map(mapearAreaApi) : AREAS_DEMO,
  );
  let areasOrdenadas = $derived(aplicarOrden(areasBase, ordenAreas));

  function moverArea(id: string, delta: number): void {
    const ids = areasOrdenadas.map((a) => a.id);
    const idx = ids.indexOf(id);
    if (idx < 0) return;
    const destino = idx + delta;
    if (destino < 0 || destino >= ids.length) return;
    const copia = [...ids];
    [copia[idx], copia[destino]] = [copia[destino], copia[idx]];
    ordenAreas = copia;
    guardar(claveOrden(), copia);
  }

  function indiceOrden(id: string): number {
    return areasOrdenadas.findIndex((a) => a.id === id);
  }

  // --- checks ---

  function estaHecha(tarea: TareaDemo, dia: string): boolean {
    const clave = `${tarea.id}|${dia}`;
    if (modoApi) return Boolean(checksApi[clave]);
    if (Object.prototype.hasOwnProperty.call(checksDemo, clave)) {
      return checksDemo[clave];
    }
    if (tarea.diasHechos <= 0) return false;
    // Semilla del demo: los últimos `diasHechos` días hasta el período.
    const desde = isoMasDias(fecha, -(tarea.diasHechos - 1));
    return dia >= desde && dia <= fecha;
  }

  async function alternarCheck(tareaId: string, dia: string): Promise<void> {
    const clave = `${tareaId}|${dia}`;
    const tarea = areasBase
      .flatMap((a) => a.tareas)
      .find((t) => t.id === tareaId);
    const actual = tarea
      ? estaHecha(tarea, dia)
      : modoApi
        ? Boolean(checksApi[clave])
        : Boolean(checksDemo[clave]);

    if (modoApi) {
      const nuevo = !actual;
      checksApi = { ...checksApi, [clave]: nuevo };
      try {
        const res = await fetch(`/api/tareas/checks/${tareaId}/${dia}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ hecho: nuevo }),
        });
        if (!res.ok) {
          await cargarChecks();
          return;
        }
        await cargarChecks();
      } catch {
        await cargarChecks();
      }
      return;
    }

    checksDemo = { ...checksDemo, [clave]: !actual };
    guardar(claveChecks(), checksDemo);
  }

  function cambiarObs(tareaId: string, valor: string): void {
    obs = { ...obs, [tareaId]: valor };
    guardar(claveObs(), obs);
  }

  // --- semana ISO, chips de días y columnas según el modo ---

  let semana = $derived.by(() => {
    const lunes = lunesDeSemana(fecha);
    const domingo = isoMasDias(lunes, 6);
    const [a1, m1, d1] = partes(lunes);
    const [a2, m2, d2] = partes(domingo);
    const meses =
      m1 === m2
        ? MESES[m1 - 1]
        : `${MESES[m1 - 1]}–${MESES[m2 - 1]}`;
    return {
      lunes,
      domingo,
      numero: numeroSemanaISO(fecha),
      // L11: sin año — «07/12 – 13/12 · Diciembre» (con ambos meses si
      // la semana cruza de mes).
      rango: `${pad(d1)}/${pad(m1)} – ${pad(d2)}/${pad(m2)} · ${meses}`,
    };
  });

  /** En Por día el encabezado es el nombre del día y el subtítulo la
   * fecha larga, como el panel de Reservas («Viernes» / «18 de
   * diciembre de 2026»). */
  const DIAS_LARGOS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
  let tituloPeriodo = $derived(
    modo === "dia" ? DIAS_LARGOS[indiceDia(fecha)] : `Semana ${semana.numero}`,
  );
  let subtituloPeriodo = $derived.by(() => {
    if (modo !== "dia") return semana.rango;
    const d = new Date(`${fecha}T12:00:00`);
    return d.toLocaleDateString("es", { day: "numeric", month: "long", year: "numeric" });
  });

  /** 5 días laborables (Mié–Dom) de la semana ISO del período. */
  let chipsSemana: Dia[] = $derived.by(() => {
    const lista: Dia[] = [];
    for (let i = 2; i <= 6; i++) {
      const iso = isoMasDias(semana.lunes, i);
      lista.push({ iso, etiqueta: ETIQUETAS_DIA[indiceDia(iso)] });
    }
    return lista;
  });

  let dias: Dia[] = $derived(
    modo === "dia"
      ? [{ iso: fecha, etiqueta: ETIQUETAS_DIA[indiceDia(fecha)] }]
      : chipsSemana,
  );

  function moverPeriodo(delta: number): void {
    fecha = isoMasDias(fecha, modo === "semana" ? delta * 7 : delta);
  }

  function elegirModo(nuevo: Modo): void {
    if (nuevo === "mes") return;
    modo = nuevo;
    // S9: la vista elegida es una preferencia por usuario.
    guardar(claveModo(), nuevo);
  }

  function irADia(iso: string): void {
    fecha = iso;
    modo = "dia";
  }

  // --- contadores por área (checks del día del período) ---

  let resumen = $derived.by(() =>
    areasOrdenadas.map((a) => {
      const delDia = a.tareas.filter((t) => ocurre(t.rrule, fecha));
      return {
        ...a,
        total: delDia.length,
        hechas: delDia.filter((t) => estaHecha(t, fecha)).length,
      };
    }),
  );
  let resumenPeriodo = $derived.by(() =>
    areasOrdenadas.map((a) => {
      let hechas = 0;
      for (const t of a.tareas) {
        for (const d of dias) {
          if (ocurre(t.rrule, d.iso) && estaHecha(t, d.iso)) hechas++;
        }
      }
      return { id: a.id, color: a.color, hechas };
    }),
  );
  let totalHechas = $derived.by(() => {
    let n = 0;
    for (const area of resumenPeriodo) n += area.hechas;
    return n;
  });
  let totalTareas = $derived.by(() => {
    let n = 0;
    for (const a of areasOrdenadas) {
      for (const t of a.tareas) {
        for (const d of dias) {
          if (ocurre(t.rrule, d.iso)) n++;
        }
      }
    }
    return n;
  });

  // --- filtro de áreas (S8) ---

  /** Selección saneada contra las áreas actuales: los IDs guardados que
   * ya no existen (p.ej. restos de la era demo, R3-001) no filtran nada;
   * si la selección queda vacía o nada coincide, se muestran todas. */
  let seleccionValida = $derived.by(() => {
    if (seleccion === null) return null;
    const vivas = seleccion.filter((id) => areasBase.some((a) => a.id === id));
    return vivas.length === 0 ? null : vivas;
  });

  function areaChipActiva(id: string): boolean {
    return seleccionValida === null || seleccionValida.includes(id);
  }

  function alternarArea(id: string): void {
    if (seleccion === null) {
      seleccion = [id];
    } else if (seleccion.includes(id)) {
      const resto = seleccion.filter((x) => x !== id);
      seleccion = resto.length > 0 ? resto : null;
    } else {
      seleccion = [...seleccion, id];
    }
    guardar(claveSeleccion(), seleccion ?? []);
  }

  function mostrarTodas(): void {
    seleccion = null;
    guardar(claveSeleccion(), []);
  }

  let areasVisibles = $derived(
    seleccionValida === null
      ? areasOrdenadas
      : areasOrdenadas.filter((a) => seleccionValida.includes(a.id)),
  );

  function tareasVisibles(area: AreaDemo): TareaDemo[] {
    return area.tareas
      .filter((t) => (encargadoFiltro ? t.resp === encargadoFiltro : true))
      .filter((t) =>
        soloPendientes
          ? ocurre(t.rrule, fecha) && !estaHecha(t, fecha)
          : true,
      );
  }

  /** Opciones del filtro: las personas configuradas (API) o los resp
   * presentes en los datos demo. */
  let opcionesEncargado = $derived.by(() => {
    if (modoApi) return personas.map((p) => p.nombre);
    const vistos = new Set<string>();
    for (const a of AREAS_DEMO) for (const t of a.tareas) if (t.resp) vistos.add(t.resp);
    return [...vistos];
  });

  function claveEncargado(s = sufijo()): string {
    return `losco.tareas.encargado.${s}`;
  }
  function claveModo(s = sufijo()): string {
    return `losco.tareas.modo.${s}`;
  }
  function elegirEncargado(nombre: string): void {
    encargadoFiltro = nombre || null;
    guardar(claveEncargado(), encargadoFiltro ?? "");
  }

  // --- edición inline (S22/S23/S24, admin + API) ---

  let editable = $derived(editando && isAdmin && modoApi);
  let creandoArea = $state<string | null>(null);
  let nuevaAreaNombre = $state("");
  let errorNuevaArea = $state("");
  let guardandoArea = $state(false);

  async function pedir(
    url: string,
    method: string,
    body?: unknown,
  ): Promise<string | null> {
    try {
      const res = await fetch(url, {
        method,
        headers:
          body !== undefined ? { "Content-Type": "application/json" } : {},
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      if (res.ok) return null;
      const data = await res.json().catch(() => null);
      return detalleError(data, res.status);
    } catch {
      return "Sin conexión con la API.";
    }
  }

  function abrirCrearArea(clave: string): void {
    creandoArea = clave;
    nuevaAreaNombre = "";
    errorNuevaArea = "";
  }

  function cancelarCrearArea(): void {
    creandoArea = null;
    nuevaAreaNombre = "";
    errorNuevaArea = "";
  }

  async function confirmarCrearArea(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (guardandoArea) return;
    const nombre = nuevaAreaNombre.trim();
    if (!nombre) {
      errorNuevaArea = "El nombre del área es obligatorio.";
      return;
    }
    guardandoArea = true;
    errorNuevaArea = "";
    const err = await pedir("/api/tareas/areas", "POST", { nombre });
    guardandoArea = false;
    if (err) {
      errorNuevaArea = err;
      return;
    }
    creandoArea = null;
    nuevaAreaNombre = "";
    await recargarAreas();
  }

  async function renombrarArea(
    id: string,
    nombre: string,
  ): Promise<string | null> {
    const err = await pedir(`/api/tareas/areas/${id}`, "PATCH", {
      nombre: nombre.trim(),
    });
    if (err) return err;
    await recargarAreas();
    return null;
  }

  async function eliminarArea(id: string): Promise<string | null> {
    const err = await pedir(`/api/tareas/areas/${id}`, "DELETE");
    if (err) return err;
    if (creandoArea === id) cancelarCrearArea();
    await recargarAreas();
    return null;
  }

  async function crearTarea(
    areaId: string,
    nombre: string,
    resp: string,
  ): Promise<string | null> {
    const err = await pedir("/api/tareas/tareas", "POST", {
      area_id: Number(areaId),
      nombre: nombre.trim(),
      resp: resp || null,
    });
    if (err) return err;
    await recargarAreas();
    return null;
  }

  /** L11: cambio de responsable inline (PATCH resp; null = sin resp). */
  async function cambiarRespTarea(
    tareaId: string,
    resp: string | null,
  ): Promise<string | null> {
    const err = await pedir(`/api/tareas/tareas/${tareaId}`, "PATCH", { resp });
    if (err) return err;
    await recargarAreas();
    return null;
  }

  async function cambiarRruleTarea(
    tareaId: string,
    rrule: string | null,
  ): Promise<string | null> {
    const err = await pedir(`/api/tareas/tareas/${tareaId}`, "PATCH", {
      rrule,
    });
    if (err) return err;
    await recargarAreas();
    return null;
  }

  async function renombrarTarea(
    tareaId: string,
    nombre: string,
  ): Promise<string | null> {
    const err = await pedir(`/api/tareas/tareas/${tareaId}`, "PATCH", {
      nombre: nombre.trim(),
    });
    if (err) return err;
    await recargarAreas();
    return null;
  }

  async function eliminarTarea(tareaId: string): Promise<string | null> {
    const err = await pedir(`/api/tareas/tareas/${tareaId}`, "DELETE");
    if (err) return err;
    await recargarAreas();
    return null;
  }

  // --- colapso (S4/S9) ---

  function estaColapsada(id: string): boolean {
    return colapsadas.includes(id);
  }

  function alternarColapsada(id: string): void {
    colapsadas = estaColapsada(id)
      ? colapsadas.filter((x) => x !== id)
      : [...colapsadas, id];
    guardar(claveColapsadas(), colapsadas);
  }
</script>

<div class="min-h-full bg-background p-5">
  <div class="mx-auto w-full max-w-[1440px] space-y-5">
    <!-- Panel de control: Período + Tareas por área, y acciones.
    L7: fiel a ResumenDiario (línea 294) — borde exterior a 90° y los
    cuadrantes separados por línea (divide-y / md:divide-x). -->
    <section class="border border-line bg-surface">
      <div class="grid grid-cols-1 divide-y divide-line md:grid-cols-2 md:divide-x md:divide-y-0">
        <!-- Período -->
        <div class="p-6">
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <h2 class="text-xs text-muted">Período</h2>
              <!-- L12: mismas clases que el "Viernes" de ResumenDiario
              (text-3xl + fecha text-sm) para que ambos paneles coincidan. -->
              <p class="text-3xl text-fg">{tituloPeriodo}</p>
              <p data-testid="rango-semana" class="mt-1 text-sm text-muted">{subtituloPeriodo}</p>
            </div>
            <!-- S21.1: flechas ‹ › con el botón bordeado de ResumenDiario
            (mismo estilo en Por día y Por semana). -->
            <div class="flex shrink-0 items-center gap-1">
              <button
                type="button"
                aria-label={modo === "semana" ? "Semana anterior" : "Día anterior"}
                title={modo === "semana" ? "Semana anterior" : "Día anterior"}
                class="rounded border border-line px-2 py-0.5 text-xs text-muted hover:bg-surface-hover"
                onclick={() => moverPeriodo(-1)}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" class="h-3.5 w-3.5"><path d="M15 19l-7-7 7-7" /></svg>
              </button>
              <!-- L11: entre las flechas, «Hoy» salta al día de la fecha. -->
              <button
                type="button"
                data-testid="boton-hoy"
                aria-label="Ir a hoy"
                title="Ir a hoy"
                class="rounded border border-line px-2 py-0.5 text-xs text-muted hover:bg-surface-hover"
                onclick={() => (fecha = hoyISO())}
              >Hoy</button>
              <button
                type="button"
                aria-label={modo === "semana" ? "Semana siguiente" : "Día siguiente"}
                title={modo === "semana" ? "Semana siguiente" : "Día siguiente"}
                class="rounded border border-line px-2 py-0.5 text-xs text-muted hover:bg-surface-hover"
                onclick={() => moverPeriodo(1)}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" class="h-3.5 w-3.5"><path d="M9 5l7 7-7 7" /></svg>
              </button>
            </div>
          </div>

          <!-- S18/L9: selector de modo — copia exacta del filtro de
          estados de ResumenDiario (tira losco-strip, chips individuales
          con borde, activo con tinte brand). -->
          <div
            class="losco-strip mt-4 inline-flex w-fit items-center gap-0.5 rounded border border-line bg-surface-hover p-0.5"
            role="group"
            aria-label="Modo de período"
          >
            <button
              type="button"
              data-testid="modo-dia"
              aria-pressed={modo === "dia"}
              onclick={() => elegirModo("dia")}
              class="rounded border px-2 py-1 text-[10px] font-bold {modo === "dia"
                ? 'border-brand/35 bg-brand/10 text-brand-text'
                : 'border-transparent text-muted hover:bg-surface-active hover:text-fg'}"
            >Por día</button>
            <button
              type="button"
              data-testid="modo-semana"
              aria-pressed={modo === "semana"}
              onclick={() => elegirModo("semana")}
              class="rounded border px-2 py-1 text-[10px] font-bold {modo === "semana"
                ? 'border-brand/35 bg-brand/10 text-brand-text'
                : 'border-transparent text-muted hover:bg-surface-active hover:text-fg'}"
            >Por semana</button>
            <button
              type="button"
              data-testid="modo-mes"
              disabled
              title="Próximamente"
              class="cursor-not-allowed rounded border border-transparent px-2 py-1 text-[10px] font-bold text-faint opacity-60"
            >Por mes</button>
          </div>

          <!-- L9: los chips de días van DEBAJO del selector de modo, SÓLO
          se ven en Por semana, y usan el mismo chip de Reservas (redon
          deado con borde, activo con tinte brand). -->
          {#if modo === "semana"}
            <div
              class="losco-strip mt-3 flex w-fit items-center gap-0.5 rounded border border-line bg-surface-hover p-0.5"
              role="group"
              aria-label="Días laborables"
            >
              {#each chipsSemana as d (d.iso)}
                <button
                  type="button"
                  data-testid={`dia-chip-${d.iso}`}
                  data-dia-chip
                  data-date={d.iso}
                  aria-pressed={d.iso === fecha}
                  class="rounded border px-2 py-1 text-[10px] font-medium {d.iso === fecha
                    ? 'border-brand/35 bg-brand/10 font-bold text-brand-text'
                    : 'border-transparent text-muted hover:bg-surface-active hover:text-fg'}"
                  onclick={() => irADia(d.iso)}
                >{d.etiqueta}</button>
              {/each}
            </div>
          {/if}
        </div>

        <!-- Tareas por área (L11: flex-col con los chips y la barra al
        pie del cuadrante, como el filtro de estados de Reservas) -->
        <div class="flex flex-col p-6">
          <h2 class="text-xs text-muted">Tareas por área</h2>
          <p data-testid="global-tareas" class="mt-0.5 flex items-baseline gap-1.5">
            <span class="text-2xl font-medium text-fg">{totalHechas}/{totalTareas}</span>
            <span class="text-sm text-muted">tareas</span>
          </p>

          <!-- S19: selector de áreas (chips con bullet + conteo) con el
          mismo componente que Reservas — copia exacta del filtro de
          estados de ResumenDiario (tira losco-strip, chips individuales
          con borde, activo con tinte brand, bullet 5px y conteo con
          tabular-nums). Si no entran, se arrastran con la barra. -->
          <div
            class="losco-strip mt-auto flex items-center gap-0.5 rounded border border-line bg-surface-hover p-0.5"
            role="group"
            aria-label="Selector de áreas"
          >
            <button
              type="button"
              data-testid="area-chip-todas"
              aria-pressed={seleccionValida === null}
              class="rounded border px-2 py-1 text-[10px] font-bold {seleccionValida === null
                ? 'border-brand/35 bg-brand/10 text-brand-text'
                : 'border-transparent text-muted hover:bg-surface-active hover:text-fg'}"
              onclick={mostrarTodas}
            >Todas</button>
            {#each resumen as a (a.id)}
              <button
                type="button"
                data-testid={`area-chip-${a.id}`}
                data-area-chip
                aria-pressed={areaChipActiva(a.id)}
                class="rounded border px-2 py-1 text-[10px] font-medium {areaChipActiva(a.id)
                  ? 'border-brand/35 bg-brand/10 text-brand-text'
                  : 'border-transparent text-muted hover:bg-surface-active hover:text-fg'}"
                onclick={() => alternarArea(a.id)}
              >
                <i
                  data-testid="area-bullet"
                  class="mr-1 inline-block h-[5px] w-[5px] rounded-full align-middle"
                  style={`background: ${a.color}`}
                ></i>{a.nombre}
                <span class="ml-0.5 tabular-nums opacity-60">({a.hechas}/{a.total})</span>
              </button>
            {/each}
          </div>

          <!-- S20/L11: la barra de progreso es idéntica a la de Reservas
          (ResumenDiario "Sector" bar): pista h-2 rounded-sm con segmentos
          por área contiguos separados por gap-0.5, extremos redondeados. -->
          <div
            class="mt-2 flex h-2 w-full shrink-0 gap-0.5 overflow-hidden rounded-sm bg-surface-active"
            role="img"
            aria-label="Progreso por área"
            data-testid="progress-bar"
          >
            {#each resumenPeriodo as a (a.id)}
              {#if a.hechas > 0}
                <div
                  data-testid={`progress-seg-${a.id}`}
                  data-progress-segment
                  class="h-full rounded-sm shrink-0"
                  style={`width: ${totalTareas > 0 ? (a.hechas / totalTareas) * 100 : 0}%; background: ${a.color}`}
                ></div>
              {/if}
            {/each}
          </div>
        </div>
      </div>

      <!-- Acciones (la línea superior ya viene de divide/borde del
      panel; padding de panel como los cuadrantes) -->
      <div class="flex flex-wrap items-center gap-3 border-t border-line px-6 py-4">
        <!-- L11: filtro por encargado funcional (antes estaba decorativo).
        Filtra las filas por responsable; la preferencia se guarda por
        usuario (S9). -->
        <label class="inline-flex h-8 items-center gap-1.5 rounded-none bg-surface-hover px-2 text-xs text-muted">
          <span>Encargado:</span>
          <select
            data-testid="filtro-encargado"
            aria-label="Filtrar por encargado"
            value={encargadoFiltro ?? ""}
            onchange={(e) => elegirEncargado((e.currentTarget as HTMLSelectElement).value)}
            class="h-6 max-w-[150px] rounded-md border border-line bg-surface px-1.5 text-xs font-medium text-fg outline outline-1 -outline-offset-1 outline-line-weak focus:outline-brand"
          >
            <option value="">Todos</option>
            {#each opcionesEncargado as nombre (nombre)}
              <option value={nombre}>{nombre}</option>
            {/each}
          </select>
        </label>
        <label class="inline-flex h-8 cursor-pointer items-center gap-2 rounded-none px-2 text-sm text-fg hover:bg-surface-hover">
          <input type="checkbox" bind:checked={soloPendientes} class="h-4 w-4 accent-brand" />
          Solo pendientes
        </label>
      </div>
    </section>

    <!-- Planilla: una AreaBox por área visible -->
    <div class="space-y-4">
      {#each areasVisibles as area (area.id)}
        <AreaBox
          {area}
          {dias}
          periodo={fecha}
          colapsada={estaColapsada(area.id)}
          tareas={tareasVisibles(area)}
          puedeSubir={indiceOrden(area.id) > 0}
          puedeBajar={indiceOrden(area.id) < areasOrdenadas.length - 1}
          {estaHecha}
          getObs={(t) => obs[t.id] ?? (modoApi ? "" : t.obs)}
          onToggleColapsada={() => alternarColapsada(area.id)}
          onSubir={() => moverArea(area.id, -1)}
          onBajar={() => moverArea(area.id, 1)}
          onToggleCheck={(id, dia) => {
            void alternarCheck(id, dia);
          }}
          onObs={cambiarObs}
          {editable}
          {personas}
          onRenombrarArea={(nombre) => renombrarArea(area.id, nombre)}
          onEliminarArea={() => eliminarArea(area.id)}
          onCrearTarea={(nombre, resp) => crearTarea(area.id, nombre, resp)}
          onRenombrarTarea={renombrarTarea}
          onEliminarTarea={eliminarTarea}
          onCambiarRespTarea={cambiarRespTarea}
          onCambiarRruleTarea={cambiarRruleTarea}
        />
        {#if editable}
          <div>
            {#if creandoArea === area.id}
              <form
                class="flex items-center gap-2"
                onsubmit={confirmarCrearArea}
              >
                <input
                  type="text"
                  maxlength="120"
                  aria-label="Nombre de la nueva área"
                  placeholder="Nombre del área"
                  bind:value={nuevaAreaNombre}
                  onkeydown={(e) => {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      cancelarCrearArea();
                    }
                  }}
                  class="h-8 min-w-0 flex-1 rounded-lg bg-surface px-3 text-sm text-fg outline outline-1 -outline-offset-1 outline-line-weak hover:outline-line-strong focus:outline-brand"
                />
                <button
                  type="submit"
                  disabled={guardandoArea}
                  aria-label="Confirmar nueva área"
                  class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand p-0 text-sm font-medium text-on-brand hover:brightness-110 active:scale-[0.97] disabled:opacity-60"
                >✓</button>
              </form>
              {#if errorNuevaArea}
                <p class="mt-1 text-xs text-danger-text" role="alert">{errorNuevaArea}</p>
              {/if}
            {:else}
              <button
                type="button"
                aria-label="Crear nueva área"
                onclick={() => abrirCrearArea(area.id)}
                class="flex w-full items-center justify-center gap-1 rounded-xl border border-dashed border-line bg-surface px-4 py-2 text-xs font-medium text-muted hover:bg-surface-hover hover:text-fg active:scale-[0.97]"
              >+ Crear nueva área</button>
            {/if}
          </div>
        {/if}
      {/each}
    </div>
  </div>
</div>
