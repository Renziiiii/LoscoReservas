<script lang="ts">
  /**
   * AreaBox (S4): tarjeta colapsable de un área — bullet del color del
   * área, nombre, "N ítems" y chevron en el header; el cuerpo es la
   * cabecera de columnas + una TaskRow por tarea.
   */
  import type { AreaDemo, TareaDemo } from "./demo";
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
  }: Props = $props();

  const columnas = $derived(
    `minmax(0,1.6fr) repeat(${dias.length},28px) 120px minmax(150px,240px)`,
  );
</script>

<section
  data-testid={`area-box-${area.id}`}
  data-area-box
  class="overflow-hidden rounded-xl border border-line-weak bg-surface"
>
  <div class="flex items-center gap-1 px-4 py-2">
    <button
      type="button"
      data-testid="area-toggle"
      aria-expanded={!colapsada}
      class="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1 py-1 text-left transition hover:bg-surface-hover focus-visible:outline-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand active:scale-[0.97]"
      onclick={onToggleColapsada}
    >
      <span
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
        {#each tareas as t (t.id)}
          <TaskRow
            tarea={t}
            {dias}
            {periodo}
            check={(dia) => estaHecha(t, dia)}
            obs={getObs(t)}
            onCheck={(dia) => onToggleCheck(t.id, dia)}
            onObs={(valor) => onObs(t.id, valor)}
          />
        {/each}
        {#if tareas.length === 0}
          <p class="px-4 py-4 text-xs text-muted">Sin tareas pendientes.</p>
        {/if}
      </div>
    </div>
  {/if}
</section>
