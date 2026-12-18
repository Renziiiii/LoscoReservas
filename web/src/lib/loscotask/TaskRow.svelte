<script lang="ts">
  /**
   * TaskRow (S5): una tarea de la planilla — nombre (máx. 2 líneas),
   * checkbox de 24px por cada día de la ventana, chip de responsable y
   * observaciones editables. En modo edición inline (S22) suma lápiz para
   * renombrar y botón para eliminar, con error inline junto a la fila.
   */
  import type { TareaDemo } from "./demo";
  import type { ApiPersona } from "./api";

  interface Props {
    tarea: TareaDemo;
    dias: { iso: string; etiqueta: string }[];
    periodo: string;
    check: (dia: string) => boolean;
    obs: string;
    onCheck: (dia: string) => void;
    onObs: (valor: string) => void;
    editable: boolean;
    personas: ApiPersona[];
    onRenombrarTarea: (nombre: string) => Promise<string | null>;
    onEliminarTarea: () => Promise<string | null>;
    onCambiarResp: (resp: string | null) => Promise<string | null>;
  }
  let {
    tarea,
    dias,
    periodo,
    check,
    obs,
    onCheck,
    onObs,
    editable,
    personas,
    onRenombrarTarea,
    onEliminarTarea,
    onCambiarResp,
  }: Props = $props();

  const columnas = $derived(
    `minmax(0,1.6fr) repeat(${dias.length},28px) 120px minmax(150px,240px)`,
  );

  let renombrando = $state(false);
  let nombreDraft = $state("");
  let error = $state("");
  let ocupado = $state(false);

  $effect(() => {
    if (!editable) {
      renombrando = false;
      error = "";
      errorResp = "";
    }
  });

  /** L11: cambio de responsable inline en modo edición. */
  let errorResp = $state("");
  async function cambiarResp(nuevo: string): Promise<void> {
    errorResp = "";
    const err = await onCambiarResp(nuevo === "" ? null : nuevo);
    if (err) errorResp = err;
  }

  function abrirRenombre(): void {
    nombreDraft = tarea.nombre;
    error = "";
    renombrando = true;
  }

  function cancelarRenombre(): void {
    renombrando = false;
    nombreDraft = tarea.nombre;
    error = "";
  }

  async function guardarNombre(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (ocupado) return;
    const nombre = nombreDraft.trim();
    if (!nombre) {
      error = "El nombre de la tarea es obligatorio.";
      return;
    }
    ocupado = true;
    error = "";
    const err = await onRenombrarTarea(nombre);
    ocupado = false;
    if (err) {
      error = err;
      return;
    }
    renombrando = false;
  }

  async function eliminar(): Promise<void> {
    if (ocupado) return;
    ocupado = true;
    error = "";
    const err = await onEliminarTarea();
    ocupado = false;
    if (err) error = err;
  }
</script>

<div
  data-testid={`task-${tarea.id}`}
  class="grid min-h-11 items-center gap-3 px-4 py-2"
  style={`grid-template-columns: ${columnas}`}
>
  <div class="min-w-0">
    {#if editable && renombrando}
      <form class="flex min-w-0 items-center gap-1" onsubmit={guardarNombre}>
        <input
          type="text"
          maxlength="120"
          aria-label={`Nombre de la tarea ${tarea.nombre}`}
          bind:value={nombreDraft}
          onkeydown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              cancelarRenombre();
            }
          }}
          class="h-8 min-w-0 flex-1 rounded-lg bg-surface px-2 text-xs text-fg outline outline-1 -outline-offset-1 outline-line-weak hover:outline-line-strong focus:outline-brand"
        />
        <button
          type="submit"
          disabled={ocupado}
          aria-label={`Guardar nombre de la tarea ${tarea.nombre}`}
          class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand p-0 text-sm font-medium text-on-brand hover:brightness-110 active:scale-[0.97] disabled:opacity-60"
        >✓</button>
      </form>
    {:else}
      <div class="flex min-w-0 items-center gap-1">
        <span class="line-clamp-2 min-w-0 flex-1 text-sm text-fg">{tarea.nombre}</span>
        {#if editable}
          <button
            type="button"
            aria-label={`Renombrar tarea ${tarea.nombre}`}
            title={`Renombrar ${tarea.nombre}`}
            disabled={ocupado}
            onclick={abrirRenombre}
            class="flex h-6 w-6 shrink-0 items-center justify-center rounded-md p-0 text-muted hover:bg-surface-hover hover:text-fg active:scale-[0.97] disabled:opacity-40"
          >
            <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z" /><path d="M13.5 6.5l4 4" /></svg>
          </button>
          <button
            type="button"
            aria-label={`Eliminar tarea ${tarea.nombre}`}
            title={`Eliminar ${tarea.nombre}`}
            disabled={ocupado}
            onclick={() => {
              void eliminar();
            }}
            class="flex h-6 w-6 shrink-0 items-center justify-center rounded-md p-0 text-danger-text hover:bg-danger-soft active:scale-[0.97] disabled:opacity-40"
          >
            <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16" /><path d="M10 11v6M14 11v6" /><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" /><path d="M9 7V4h6v3" /></svg>
          </button>
        {/if}
      </div>
    {/if}
    {#if editable && error}
      <p
        data-testid={`task-error-${tarea.id}`}
        class="mt-1 text-xs text-danger-text"
        role="alert"
      >{error}</p>
    {/if}
  </div>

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

  <!-- Resp.: en modo edición un select con las personas; fuera de él,
  chip tipo avatar con la inicial + nombre, o "—" -->
  <div class="min-w-0">
    {#if editable}
      <select
        aria-label={`Responsable de ${tarea.nombre}`}
        value={tarea.resp ?? ""}
        onchange={(e) => void cambiarResp((e.currentTarget as HTMLSelectElement).value)}
        class="h-7 w-full max-w-[130px] rounded-lg bg-surface px-2 text-xs outline outline-1 -outline-offset-1 outline-line-weak focus:outline-brand"
      >
        <option value="">—</option>
        {#each personas as p (p.id)}
          <option value={p.nombre}>{p.nombre}</option>
        {/each}
      </select>
      {#if errorResp}
        <p class="mt-0.5 text-xs text-danger" role="alert">{errorResp}</p>
      {/if}
    {:else if tarea.resp}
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
