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
  import { AREAS_DEMO, type AreaDemo, type TareaDemo } from "./demo";
  import { type ApiArea, type ApiCheck } from "./api";
  import AreaBox from "./AreaBox.svelte";
  import EditarListado from "./EditarListado.svelte";

  interface Props {
    usuario: string | null;
    isAdmin?: boolean;
  }
  let { usuario, isAdmin = false }: Props = $props();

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
  const COLOR_NEUTRO = "#94a3b8";

  let fecha = $state(hoyISO());
  /** null = "Todas" (sin filtro); array = sólo esas áreas visibles. */
  let seleccion = $state<string[] | null>(null);
  let colapsadas = $state<string[]>([]);
  /** Orden preferido por el usuario (ids en string); preferencia, no rol. */
  let ordenAreas = $state<string[]>([]);
  /** Observaciones por tareaId (overrides por usuario). */
  let obs = $state<Record<string, string>>({});
  let soloPendientes = $state(false);
  let editando = $state(false);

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
  }

  // Cargar al montar y cada vez que llega/cambia el username de la sesión.
  $effect(() => {
    const suf = usuario ?? "anon";
    untrack(() => cargar(suf));
  });

  // --- datos de la API ---

  function mapearAreaApi(a: ApiArea): AreaDemo {
    return {
      id: String(a.id),
      nombre: a.nombre,
      color: a.color || COLOR_NEUTRO,
      tareas: (a.tareas ?? []).map((t) => ({
        id: String(t.id),
        nombre: t.nombre,
        resp: t.resp,
        obs: "",
        diasHechos: 0,
      })),
    };
  }

  async function cargarChecks(fechaRef: string): Promise<void> {
    const seq = ++checksSeq;
    const desde = isoMasDias(fechaRef, -2);
    const hasta = isoMasDias(fechaRef, 2);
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
      await cargarChecks(fecha);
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
      await cargarChecks(fecha);
    } catch {
      // se conserva lo último cargado
    }
  }

  onMount(() => {
    void cargarAreasApi();
  });

  // Al mover el período (o pasar a modo API) se refrescan los checks.
  $effect(() => {
    const f = fecha;
    if (!modoApi) return;
    untrack(() => {
      void cargarChecks(f);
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
          await cargarChecks(fecha);
          return;
        }
        await cargarChecks(fecha);
      } catch {
        await cargarChecks(fecha);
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

  // --- ventana de 5 días centrada en el período ---

  let dias = $derived.by(() => {
    const lista: { iso: string; etiqueta: string }[] = [];
    for (let delta = -2; delta <= 2; delta++) {
      const iso = isoMasDias(fecha, delta);
      const [a, m, d] = partes(iso);
      const etiqueta = ETIQUETAS_DIA[new Date(a, m - 1, d).getDay()];
      lista.push({ iso, etiqueta });
    }
    return lista;
  });

  function moverPeriodo(delta: number): void {
    fecha = isoMasDias(fecha, delta);
  }

  // --- contadores por área (checks del día del período) ---

  let resumen = $derived.by(() =>
    areasOrdenadas.map((a) => ({
      ...a,
      hechas: a.tareas.filter((t) => estaHecha(t, fecha)).length,
    })),
  );
  let totalHechas = $derived(resumen.reduce((n, a) => n + a.hechas, 0));
  let totalTareas = $derived(
    areasOrdenadas.reduce((n, a) => n + a.tareas.length, 0),
  );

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
    return soloPendientes
      ? area.tareas.filter((t) => !estaHecha(t, fecha))
      : area.tareas;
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
    <!-- Panel de control: Período + Tareas por área, y acciones. -->
    <section class="rounded-xl border border-line-weak bg-surface p-5">
      <div class="grid gap-5 md:grid-cols-2">
        <!-- Período -->
        <div>
          <h2 class="text-base font-medium text-fg">Período</h2>
          <div class="mt-3 flex items-center gap-2">
            <button
              type="button"
              aria-label="Día anterior"
              title="Día anterior"
              class="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-muted outline outline-1 -outline-offset-1 outline-line-weak hover:bg-surface-hover hover:text-fg focus-visible:outline-brand active:scale-[0.97]"
              onclick={() => moverPeriodo(-1)}
            >
              <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 7l-5 5 5 5" /></svg>
            </button>
            <input
              type="date"
              aria-label="Período"
              value={fecha}
              onchange={(e) => {
                const v = (e.currentTarget as HTMLInputElement).value;
                if (v) fecha = v;
              }}
              class="h-10 min-w-0 flex-1 rounded-lg bg-surface px-3 text-sm text-fg outline outline-1 -outline-offset-1 outline-line-weak hover:outline-line-strong focus:outline-brand"
            />
            <button
              type="button"
              aria-label="Día siguiente"
              title="Día siguiente"
              class="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-muted outline outline-1 -outline-offset-1 outline-line-weak hover:bg-surface-hover hover:text-fg focus-visible:outline-brand active:scale-[0.97]"
              onclick={() => moverPeriodo(1)}
            >
              <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 7l5 5-5 5" /></svg>
            </button>
          </div>
          <p class="mt-2 text-xs text-muted">Los checks y el contador refieren al día del período.</p>
        </div>

        <!-- Tareas por área -->
        <div>
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <h2 class="text-base font-medium text-fg">Tareas por área</h2>
            <span data-testid="global-tareas" class="text-xs text-muted">
              <span class="text-lg font-medium text-fg">{totalHechas}/{totalTareas}</span> tareas
            </span>
          </div>

          <!-- Selector de áreas (chips con bullet + conteo) -->
          <div class="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Selector de áreas">
            <button
              type="button"
              data-testid="area-chip-todas"
              aria-pressed={seleccionValida === null}
              class="inline-flex h-8 items-center rounded-lg px-2.5 text-xs font-medium outline outline-1 -outline-offset-1 transition active:scale-[0.97] {seleccionValida === null
                ? 'bg-surface-active text-fg outline-line'
                : 'bg-surface text-muted outline-line-weak hover:bg-surface-hover hover:text-fg'}"
              onclick={mostrarTodas}
            >Todas</button>
            {#each resumen as a (a.id)}
              <button
                type="button"
                data-testid={`area-chip-${a.id}`}
                data-area-chip
                aria-pressed={areaChipActiva(a.id)}
                class="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium outline outline-1 -outline-offset-1 transition active:scale-[0.97] {areaChipActiva(a.id)
                  ? 'bg-surface-active text-fg outline-line'
                  : 'bg-surface text-muted outline-line-weak hover:bg-surface-hover hover:text-fg'}"
                onclick={() => alternarArea(a.id)}
              >
                <span
                  data-testid="area-bullet"
                  class="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={`background: ${a.color}`}
                ></span>
                <span>{a.nombre} ({a.hechas}/{a.tareas.length})</span>
              </button>
            {/each}
          </div>

          <!-- Progreso por área: una barra fina por área, proporcional a d/n. -->
          <div class="mt-3 flex gap-1" role="img" aria-label="Progreso por área">
            {#each resumen as a (a.id)}
              <div class="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-hover">
                <div
                  class="h-full rounded-full"
                  style={`width: ${a.tareas.length > 0 ? (a.hechas / a.tareas.length) * 100 : 0}%; background: ${a.color}`}
                ></div>
              </div>
            {/each}
          </div>
        </div>
      </div>

      <!-- Acciones -->
      <div class="mt-5 flex flex-wrap items-center gap-3 border-t border-line-weak pt-4">
        <span class="text-xs text-muted">
          Encargado: <span class="font-medium text-fg">{usuario ?? "—"}</span>
        </span>
        <label class="inline-flex h-8 cursor-pointer items-center gap-2 rounded-lg px-2 text-sm text-fg hover:bg-surface-hover">
          <input type="checkbox" bind:checked={soloPendientes} class="h-4 w-4 accent-brand" />
          Solo pendientes
        </label>
        <button
          type="button"
          disabled={!isAdmin}
          title={isAdmin ? "Editar áreas y tareas" : "Solo administradores"}
          onclick={() => {
            if (isAdmin) editando = true;
          }}
          class="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm font-medium outline outline-1 -outline-offset-1 active:scale-[0.97] {isAdmin
            ? 'cursor-pointer text-brand-text outline-line-weak hover:bg-surface-hover'
            : 'cursor-not-allowed text-faint opacity-60 outline-line-weak'}"
        >✎ Editar listado</button>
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
        />
      {/each}
    </div>
  </div>

  {#if editando && isAdmin}
    <EditarListado
      open={editando}
      areas={apiAreas}
      onClose={() => (editando = false)}
      onReload={recargarAreas}
    />
  {/if}
</div>
