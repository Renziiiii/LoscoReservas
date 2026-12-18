<script lang="ts">
  /**
   * Panel de Tareas (loscotask T3): cuadrante de control (Período +
   * Tareas por área con chips y barra segmentada), fila de acciones y la
   * planilla de AreaBox/TaskRow.
   *
   * S8: los chips filtran por área en multiselección independiente;
   * "Todas" limpia la selección. S9: selección, áreas colapsadas, checks
   * y observaciones se guardan por usuario en localStorage.
   */
  import { untrack } from "svelte";
  import { AREAS_DEMO, TOTAL_TAREAS_DEMO, type AreaDemo, type TareaDemo } from "./demo";
  import AreaBox from "./AreaBox.svelte";

  interface Props {
    usuario: string | null;
  }
  let { usuario }: Props = $props();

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

  let fecha = $state(hoyISO());
  /** null = "Todas" (sin filtro); array = sólo esas áreas visibles. */
  let seleccion = $state<string[] | null>(null);
  let colapsadas = $state<string[]>([]);
  /** Entradas explícitas del usuario: "tareaId|YYYY-MM-DD" → boolean. */
  let checks = $state<Record<string, boolean>>({});
  /** Observaciones por tareaId (combinadas con la semilla del demo). */
  let obs = $state<Record<string, string>>({});
  let soloPendientes = $state(false);

  function obsBase(): Record<string, string> {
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
  function claveChecks(s = sufijo()): string {
    return `losco.tareas.checks.${s}`;
  }
  function claveObs(s = sufijo()): string {
    return `losco.tareas.obs.${s}`;
  }

  const IDS_AREAS = new Set(AREAS_DEMO.map((a) => a.id));

  function cargar(suf: string): void {
    const sel = leer(claveSeleccion(suf));
    const selValida = Array.isArray(sel)
      ? sel.filter((x): x is string => typeof x === "string" && IDS_AREAS.has(x))
      : [];
    seleccion = selValida.length > 0 ? selValida : null;

    const col = leer(claveColapsadas(suf));
    colapsadas = Array.isArray(col)
      ? col.filter((x): x is string => typeof x === "string" && IDS_AREAS.has(x))
      : [];

    const ch = leer(claveChecks(suf));
    checks =
      ch && typeof ch === "object" && !Array.isArray(ch)
        ? { ...(ch as Record<string, boolean>) }
        : {};

    const ob = leer(claveObs(suf));
    obs = {
      ...obsBase(),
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

  // --- semilla del demo + checks explícitos ---

  function estaHecha(tarea: TareaDemo, dia: string): boolean {
    const clave = `${tarea.id}|${dia}`;
    if (Object.prototype.hasOwnProperty.call(checks, clave)) return checks[clave];
    if (tarea.diasHechos <= 0) return false;
    // Semilla: los últimos `diasHechos` días hasta el día del período.
    const desde = isoMasDias(fecha, -(tarea.diasHechos - 1));
    return dia >= desde && dia <= fecha;
  }

  function alternarCheck(tareaId: string, dia: string): void {
    const clave = `${tareaId}|${dia}`;
    const tarea = AREAS_DEMO.flatMap((a) => a.tareas).find((t) => t.id === tareaId);
    const actual = tarea ? estaHecha(tarea, dia) : Boolean(checks[clave]);
    checks = { ...checks, [clave]: !actual };
    guardar(claveChecks(), checks);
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
    AREAS_DEMO.map((a) => ({
      ...a,
      hechas: a.tareas.filter((t) => estaHecha(t, fecha)).length,
    })),
  );
  let totalHechas = $derived(resumen.reduce((n, a) => n + a.hechas, 0));

  // --- filtro de áreas (S8) ---

  function areaChipActiva(id: string): boolean {
    return seleccion === null || seleccion.includes(id);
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
    seleccion === null
      ? AREAS_DEMO
      : AREAS_DEMO.filter((a) => seleccion!.includes(a.id)),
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
              <span class="text-lg font-medium text-fg">{totalHechas}/{TOTAL_TAREAS_DEMO}</span> tareas
            </span>
          </div>

          <!-- Selector de áreas (chips con bullet + conteo) -->
          <div class="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Selector de áreas">
            <button
              type="button"
              data-testid="area-chip-todas"
              aria-pressed={seleccion === null}
              class="inline-flex h-8 items-center rounded-lg px-2.5 text-xs font-medium outline outline-1 -outline-offset-1 transition active:scale-[0.97] {seleccion === null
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
          disabled
          title="La edición del listado llega con el backend (T4+)"
          class="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-faint outline outline-1 -outline-offset-1 outline-line-weak disabled:cursor-not-allowed disabled:opacity-60"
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
          {estaHecha}
          getObs={(t) => obs[t.id] ?? ""}
          onToggleColapsada={() => alternarColapsada(area.id)}
          onToggleCheck={alternarCheck}
          onObs={cambiarObs}
        />
      {/each}
    </div>
  </div>
</div>
