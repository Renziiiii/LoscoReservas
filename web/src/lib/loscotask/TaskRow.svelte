<script lang="ts">
  /**
   * TaskRow (S5): una tarea de la planilla — nombre (máx. 2 líneas),
   * checkbox de 24px por cada día de la ventana, chip de responsable y
   * observaciones editables.
   */
  import type { TareaDemo } from "./demo";

  interface Props {
    tarea: TareaDemo;
    dias: { iso: string; etiqueta: string }[];
    periodo: string;
    check: (dia: string) => boolean;
    obs: string;
    onCheck: (dia: string) => void;
    onObs: (valor: string) => void;
  }
  let { tarea, dias, periodo, check, obs, onCheck, onObs }: Props = $props();

  const columnas = $derived(
    `minmax(0,1.6fr) repeat(${dias.length},28px) 120px minmax(150px,240px)`,
  );
</script>

<div
  data-testid={`task-${tarea.id}`}
  class="grid min-h-11 items-center gap-3 px-4 py-2"
  style={`grid-template-columns: ${columnas}`}
>
  <span class="line-clamp-2 text-sm text-fg">{tarea.nombre}</span>

  {#each dias as d (d.iso)}
    {@const hecha = check(d.iso)}
    <button
      type="button"
      role="checkbox"
      aria-checked={hecha}
      aria-label={`${tarea.nombre} ${d.iso}`}
      data-date={d.iso}
      data-periodo={d.iso === periodo ? "true" : undefined}
      class="mx-auto flex h-6 w-6 items-center justify-center rounded-md border transition active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand {hecha
        ? 'border-brand bg-brand text-on-brand'
        : 'border-line-strong bg-surface text-transparent hover:bg-surface-hover'} {d.iso === periodo
        ? 'outline outline-1 outline-brand/40'
        : ''}"
      onclick={() => onCheck(d.iso)}
    >
      <svg
        class="h-3.5 w-3.5"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2.5"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      ><path d="M5 12l5 5L20 7" /></svg>
    </button>
  {/each}

  <!-- Resp.: chip tipo avatar con la inicial + nombre, o "—" -->
  <div class="min-w-0">
    {#if tarea.resp}
      <span class="inline-flex h-6 max-w-full items-center gap-1.5 rounded-md bg-surface-hover px-2 text-xs text-muted">
        <span
          class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-medium text-brand-text"
          aria-hidden="true"
        >{tarea.resp.charAt(0).toUpperCase()}</span>
        <span class="truncate">{tarea.resp}</span>
      </span>
    {:else}
      <span class="text-xs text-faint" aria-label="Sin responsable">—</span>
    {/if}
  </div>

  <!-- Observaciones editables -->
  <input
    type="text"
    value={obs}
    placeholder="Anotar…"
    aria-label={`Observaciones de ${tarea.nombre}`}
    oninput={(e) => onObs((e.currentTarget as HTMLInputElement).value)}
    class="h-8 w-full rounded-lg bg-surface px-2 text-xs text-fg outline outline-1 -outline-offset-1 outline-line-weak placeholder:text-faint hover:outline-line-strong focus:outline-brand"
  />
</div>
