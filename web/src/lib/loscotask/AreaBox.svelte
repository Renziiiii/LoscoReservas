<script lang="ts">
  /**
   * AreaBox (S4): tarjeta colapsable de un área — bullet del color del
   * área, nombre, "N ítems" y chevron en el header; el cuerpo es la
   * cabecera de columnas + una TaskRow por tarea. En modo edición inline
   * (S22/S24) suma renombrar/eliminar área y «+ Nueva tarea» al final.
   */
  import type { AreaDemo, TareaDemo } from "./demo";
  import type { ApiPersona } from "./api";
  import { parseFrecuencia } from "./rrule";
  import TaskRow from "./TaskRow.svelte";

  interface Props {
    area: AreaDemo;
    dias: { iso: string; etiqueta: string }[];
    periodo: string;
    colapsada: boolean;
    tareas: TareaDemo[];
    puedeSubir: boolean;
    puedeBajar: boolean;
    estaHecha: (tarea: TareaDemo, dia: string) => boolean;
    getObs: (tarea: TareaDemo) => string;
    onToggleColapsada: () => void;
    onSubir: () => void;
    onBajar: () => void;
    onToggleCheck: (tareaId: string, dia: string) => void;
    onObs: (tareaId: string, valor: string) => void;
    editable: boolean;
    personas: ApiPersona[];
    onRenombrarArea: (nombre: string) => Promise<string | null>;
    onEliminarArea: () => Promise<string | null>;
    onCrearTarea: (nombre: string, resp: string) => Promise<string | null>;
    onRenombrarTarea: (tareaId: string, nombre: string) => Promise<string | null>;
    onEliminarTarea: (tareaId: string) => Promise<string | null>;
    onCambiarRespTarea: (tareaId: string, resp: string | null) => Promise<string | null>;
    onCambiarRruleTarea: (tareaId: string, rrule: string | null) => Promise<string | null>;
    onArchivarTarea: (tareaId: string, archivada: boolean) => Promise<string | null>;
  }
  let {
    area,
    dias,
    periodo,
    colapsada,
    tareas,
    puedeSubir,
    puedeBajar,
    estaHecha,
    getObs,
    onToggleColapsada,
    onSubir,
    onBajar,
    onToggleCheck,
    onObs,
    editable,
    personas,
    onRenombrarArea,
    onEliminarArea,
    onCrearTarea,
    onRenombrarTarea,
    onEliminarTarea,
    onCambiarRespTarea,
    onCambiarRruleTarea,
    onArchivarTarea,
  }: Props = $props();

  const columnas = $derived(
    `minmax(0,1.6fr) repeat(${dias.length},28px) 120px minmax(150px,240px)`,
  );

  /** S25: agrupa las tareas por frecuencia, en el orden pedido y sólo
   * los grupos no vacíos. */
  const grupos = $derived.by(() => {
    const orden = [
      { key: "diarias", label: "Diarias", freq: "DAILY" },
      { key: "semanales", label: "Semanales", freq: "WEEKLY" },
      { key: "mensuales", label: "Mensuales", freq: "MONTHLY" },
      { key: "anuales", label: "Anuales", freq: "YEARLY" },
    ] as const;
    const porFreq = new Map<string, TareaDemo[]>();
    for (const t of tareas) {
      const freq = parseFrecuencia(t.rrule).freq;
      const lista = porFreq.get(freq) ?? [];
      lista.push(t);
      porFreq.set(freq, lista);
    }
    return orden
      .map((g) => ({ ...g, tareas: porFreq.get(g.freq) ?? [] }))
      .filter((g) => g.tareas.length > 0);
  });

  let renombrando = $state(false);
  let nombreDraft = $state("");
  let errorArea = $state("");
  let ocupado = $state(false);
  let creandoTarea = $state(false);
  let nuevaTareaNombre = $state("");
  let nuevaTareaResp = $state("");
  let errorNuevaTarea = $state("");
  let guardandoTarea = $state(false);

  $effect(() => {
    if (!editable) {
      renombrando = false;
      creandoTarea = false;
      errorArea = "";
      errorNuevaTarea = "";
    }
  });

  function abrirRenombreArea(): void {
    nombreDraft = area.nombre;
    errorArea = "";
    renombrando = true;
  }

  function cancelarRenombreArea(): void {
    renombrando = false;
    nombreDraft = area.nombre;
    errorArea = "";
  }

  async function guardarNombreArea(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (ocupado) return;
    const nombre = nombreDraft.trim();
    if (!nombre) {
      errorArea = "El nombre del área es obligatorio.";
      return;
    }
    ocupado = true;
    errorArea = "";
    const err = await onRenombrarArea(nombre);
    ocupado = false;
    if (err) {
      errorArea = err;
      return;
    }
    renombrando = false;
  }

  async function eliminarArea(): Promise<void> {
    if (ocupado) return;
    ocupado = true;
    errorArea = "";
    const err = await onEliminarArea();
    ocupado = false;
    if (err) errorArea = err;
  }

  function abrirCrearTarea(): void {
    nuevaTareaNombre = "";
    nuevaTareaResp = "";
    errorNuevaTarea = "";
    creandoTarea = true;
  }

  function cancelarCrearTarea(): void {
    creandoTarea = false;
    nuevaTareaNombre = "";
    nuevaTareaResp = "";
    errorNuevaTarea = "";
  }

  async function confirmarCrearTarea(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (guardandoTarea) return;
    const nombre = nuevaTareaNombre.trim();
    if (!nombre) {
      errorNuevaTarea = "El nombre de la tarea es obligatorio.";
      return;
    }
    guardandoTarea = true;
    errorNuevaTarea = "";
    const err = await onCrearTarea(nombre, nuevaTareaResp);
    guardandoTarea = false;
    if (err) {
      errorNuevaTarea = err;
      return;
    }
    creandoTarea = false;
    nuevaTareaNombre = "";
    nuevaTareaResp = "";
  }
</script>

<section
  data-testid={`area-box-${area.id}`}
  data-area-box
  class="overflow-hidden rounded-xl border border-line-weak bg-surface"
>
  <div class="flex items-center gap-1 px-4 py-2">
    {#if editable && renombrando}
      <form
        class="flex min-w-0 flex-1 items-center gap-2 px-1 py-1"
        onsubmit={guardarNombreArea}
      >
        <span
          class="h-1.5 w-1.5 shrink-0 rounded-full"
          style={`background: ${area.color}`}
          aria-hidden="true"
        ></span>
        <input
          type="text"
          maxlength="120"
          aria-label={`Nombre del área ${area.nombre}`}
          bind:value={nombreDraft}
          onkeydown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              cancelarRenombreArea();
            }
          }}
          class="h-8 min-w-0 flex-1 rounded-lg bg-surface px-2 text-sm text-fg outline outline-1 -outline-offset-1 outline-line-weak hover:outline-line-strong focus:outline-brand"
        />
        <button
          type="submit"
          disabled={ocupado}
          aria-label={`Guardar nombre del área ${area.nombre}`}
          class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand p-0 text-sm font-medium text-on-brand hover:brightness-110 active:scale-[0.97] disabled:opacity-60"
        >✓</button>
      </form>
    {:else}
      <button
        type="button"
        data-testid="area-toggle"
        aria-expanded={!colapsada}
        class="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1 py-1 text-left transition hover:bg-surface-hover focus-visible:outline-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand active:scale-[0.97]"
        onclick={onToggleColapsada}
      >
        <span
          data-testid="area-box-bullet"
          class="h-1.5 w-1.5 shrink-0 rounded-full"
          style={`background: ${area.color}`}
          aria-hidden="true"
        ></span>
        <span class="truncate text-sm font-medium text-fg">{area.nombre}</span>
        <span class="shrink-0 text-xs text-muted">{tareas.length} ítems</span>
        <svg
          class="ml-auto h-4 w-4 shrink-0 text-muted transition-transform {colapsada ? '' : 'rotate-90'}"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        ><path d="M9 7l5 5-5 5" /></svg>
      </button>
    {/if}

    {#if editable && !renombrando}
      <button
        type="button"
        aria-label={`Renombrar área ${area.nombre}`}
        title={`Renombrar ${area.nombre}`}
        disabled={ocupado}
        onclick={abrirRenombreArea}
        class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg p-0 text-muted hover:bg-surface-hover hover:text-fg active:scale-[0.97] disabled:opacity-40"
      >
        <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z" /><path d="M13.5 6.5l4 4" /></svg>
      </button>
      <button
        type="button"
        aria-label={`Eliminar área ${area.nombre}`}
        title={`Eliminar ${area.nombre}`}
        disabled={ocupado}
        onclick={() => {
          void eliminarArea();
        }}
        class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg p-0 text-danger-text hover:bg-danger-soft active:scale-[0.97] disabled:opacity-40"
      >
        <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16" /><path d="M10 11v6M14 11v6" /><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" /><path d="M9 7V4h6v3" /></svg>
      </button>
    {/if}

    <button
      type="button"
      aria-label={`Subir ${area.nombre}`}
      title={`Subir ${area.nombre}`}
      disabled={!puedeSubir}
      onclick={onSubir}
      class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg p-0 text-muted hover:bg-surface-hover hover:text-fg active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40"
    >
      <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 14l5-5 5 5" /></svg>
    </button>
    <button
      type="button"
      aria-label={`Bajar ${area.nombre}`}
      title={`Bajar ${area.nombre}`}
      disabled={!puedeBajar}
      onclick={onBajar}
      class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg p-0 text-muted hover:bg-surface-hover hover:text-fg active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40"
    >
      <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10l5 5 5-5" /></svg>
    </button>
  </div>

  {#if editable && errorArea}
    <p
      data-testid={`area-error-${area.id}`}
      class="px-4 pb-2 text-xs text-danger-text"
      role="alert"
    >{errorArea}</p>
  {/if}

  {#if !colapsada}
    <div class="border-t border-line-weak">
      <!-- Cabecera de columnas: Tarea | 5 días | Resp. | Observaciones -->
      <div
        class="grid items-center gap-3 border-b border-line-weak bg-surface-hover px-4 py-2 text-xs font-medium text-muted"
        style={`grid-template-columns: ${columnas}`}
      >
        <span>Tarea</span>
        {#each dias as d (d.iso)}
          <span
            data-testid="weekday-label"
            data-periodo={d.iso === periodo ? "true" : undefined}
            class="text-center {d.iso === periodo ? 'text-brand-text' : ''}"
            title={d.iso}
          >{d.etiqueta}</span>
        {/each}
        <span>Resp.</span>
        <span>Observaciones</span>
      </div>

      <div class="divide-y divide-line-weak">
        {#each grupos as g (g.freq)}
          <div
            data-testid={`grupo-${g.key}`}
            data-grupo={g.freq}
            class="px-4 py-2 text-xs font-medium text-muted"
          >{g.label}</div>
          {#each g.tareas as t (t.id)}
            <!-- L15: las filas quedan más indentadas que el sub-encabezado
            para distinguirse de las categorías (Diarias/Semanales/…). -->
            <TaskRow
              tarea={t}
              {dias}
              {periodo}
              check={(dia) => estaHecha(t, dia)}
              obs={getObs(t)}
              onCheck={(dia) => onToggleCheck(t.id, dia)}
              onObs={(valor) => onObs(t.id, valor)}
              {editable}
              {personas}
              onRenombrarTarea={(nombre) => onRenombrarTarea(t.id, nombre)}
              onEliminarTarea={() => onEliminarTarea(t.id)}
              onCambiarResp={(resp) => onCambiarRespTarea(t.id, resp)}
              onCambiarRrule={(rrule) => onCambiarRruleTarea(t.id, rrule)}
              onArchivarTarea={(archivada) => onArchivarTarea(t.id, archivada)}
            />
          {/each}
        {/each}
        {#if tareas.length === 0 && !editable}
          <p class="px-4 py-4 text-xs text-muted">Sin tareas pendientes.</p>
        {/if}

        {#if editable}
          <div class="px-4 py-2">
            {#if creandoTarea}
              <form
                class="flex flex-wrap items-center gap-2"
                onsubmit={confirmarCrearTarea}
              >
                <input
                  type="text"
                  maxlength="120"
                  aria-label={`Nueva tarea en ${area.nombre}`}
                  placeholder="Nombre de la tarea"
                  bind:value={nuevaTareaNombre}
                  onkeydown={(e) => {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      cancelarCrearTarea();
                    }
                  }}
                  class="h-8 min-w-0 flex-1 rounded-lg bg-surface px-3 text-sm text-fg outline outline-1 -outline-offset-1 outline-line-weak hover:outline-line-strong focus:outline-brand"
                />
                <select
                  aria-label={`Responsable de la nueva tarea en ${area.nombre}`}
                  bind:value={nuevaTareaResp}
                  class="h-8 rounded-lg bg-surface px-2 text-xs text-fg outline outline-1 -outline-offset-1 outline-line-weak hover:outline-line-strong focus:outline-brand"
                >
                  <option value="">Sin responsable</option>
                  {#each personas as p (p.id)}
                    <option value={p.nombre}>{p.nombre}</option>
                  {/each}
                </select>
                <button
                  type="submit"
                  disabled={guardandoTarea}
                  aria-label={`Confirmar nueva tarea en ${area.nombre}`}
                  class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand p-0 text-sm font-medium text-on-brand hover:brightness-110 active:scale-[0.97] disabled:opacity-60"
                >✓</button>
              </form>
              {#if errorNuevaTarea}
                <p class="mt-1 text-xs text-danger-text" role="alert">{errorNuevaTarea}</p>
              {/if}
            {:else}
              <button
                type="button"
                onclick={abrirCrearTarea}
                class="flex h-8 w-full items-center gap-1.5 rounded-lg px-1 text-left text-xs font-medium text-muted hover:bg-surface-hover hover:text-fg active:scale-[0.97]"
              >+ Nueva tarea</button>
            {/if}
          </div>
        {/if}
      </div>
    </div>
  {/if}
</section>
