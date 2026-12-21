<script lang="ts">
  /**
   * TaskRow (S5): una tarea de la planilla — nombre (máx. 2 líneas),
   * checkbox de 24px por cada día de la ventana, chip de responsable y
   * observaciones editables. En modo edición inline (S22) suma lápiz para
   * renombrar, botón para eliminar y (S28) chevron para configurar la
   * recurrencia RRULE; los días sin ocurrencia no muestran checkbox (S27).
   */
  import type { TareaDemo } from "./demo";
  import type { ApiPersona } from "./api";
  import { ocurre, parseFrecuencia } from "./rrule";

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
    onCambiarRrule: (rrule: string | null) => Promise<string | null>;
    onArchivarTarea: (archivada: boolean) => Promise<string | null>;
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
    onCambiarRrule,
    onArchivarTarea,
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
      expandida = false;
      error = "";
      errorResp = "";
      errorRrule = "";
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

  /** S30: archivar/restaurar la tarea en modo edición. */
  async function archivar(): Promise<void> {
    if (ocupado) return;
    ocupado = true;
    error = "";
    const err = await onArchivarTarea(!tarea.archivada);
    ocupado = false;
    if (err) error = err;
  }

  // --- S28: configuración de recurrencia ---

  const DIAS_SEMANA = [
    { code: "MO", label: "Lun", nombre: "Lunes" },
    { code: "TU", label: "Mar", nombre: "Martes" },
    { code: "WE", label: "Mié", nombre: "Miércoles" },
    { code: "TH", label: "Jue", nombre: "Jueves" },
    { code: "FR", label: "Vie", nombre: "Viernes" },
    { code: "SA", label: "Sáb", nombre: "Sábado" },
    { code: "SU", label: "Dom", nombre: "Domingo" },
  ];

  let expandida = $state(false);
  let freqSel = $state("DAILY");
  let diasSel = $state<string[]>([]);
  let diaMes = $state(1);
  let errorRrule = $state("");
  let guardandoRrule = $state(false);

  function codigoDiaSemana(iso: string): string {
    const [a, m, d] = iso.split("-").map(Number);
    const dow = new Date(a, m - 1, d).getDay();
    return ["SU", "MO", "TU", "WE", "TH", "FR", "SA"][dow];
  }

  function abrirRecurrencia(): void {
    const regla = parseFrecuencia(tarea.rrule);
    if (regla.freq === "WEEKLY" && regla.interval > 1) {
      freqSel = "WEEKLY2";
    } else {
      freqSel = regla.freq;
    }
    const dowPeriodo = codigoDiaSemana(periodo);
    diasSel =
      regla.byday.length > 0 ? [...regla.byday] : [dowPeriodo];
    const diaPeriodo = Number(periodo.slice(8, 10)) || 1;
    const diaRegla =
      regla.bymonthday?.[0] ??
      (regla.dtstart ? Number(regla.dtstart.slice(8, 10)) : null);
    diaMes = diaRegla && Number.isFinite(diaRegla) ? diaRegla : diaPeriodo;
    errorRrule = "";
    expandida = true;
  }

  function cancelarRecurrencia(): void {
    expandida = false;
    errorRrule = "";
  }

  function toggleDia(code: string): void {
    diasSel = diasSel.includes(code)
      ? diasSel.filter((c) => c !== code)
      : [...diasSel, code];
  }

  function construirRrule(): string | null {
    if (freqSel === "DAILY") return null;
    const dtstart = `DTSTART=${periodo}`;
    if (freqSel === "WEEKLY" || freqSel === "WEEKLY2") {
      const ordenados = DIAS_SEMANA.map((d) => d.code).filter((c) =>
        diasSel.includes(c),
      );
      const byday =
        ordenados.length > 0
          ? ordenados.join(",")
          : codigoDiaSemana(periodo);
      const interval = freqSel === "WEEKLY2" ? ";INTERVAL=2" : "";
      return `FREQ=WEEKLY${interval};BYDAY=${byday};${dtstart}`;
    }
    const dia = Math.min(31, Math.max(1, Math.trunc(Number(diaMes) || 1)));
    if (freqSel === "MONTHLY") {
      return `FREQ=MONTHLY;BYMONTHDAY=${dia};${dtstart}`;
    }
    return `FREQ=YEARLY;BYMONTHDAY=${dia};${dtstart}`;
  }

  let rruleResultado = $derived(construirRrule());
  /** L12: el resumen visible es legible, nunca la RRULE cruda (que sólo
   * viaja en el PATCH). */
  const NOMBRES_DIAS: Record<string, string> = {
    MO: "Lunes",
    TU: "Martes",
    WE: "Miércoles",
    TH: "Jueves",
    FR: "Viernes",
    SA: "Sábado",
    SU: "Domingo",
  };
  let resumenRrule = $derived.by(() => {
    if (freqSel === "DAILY") return "Diaria";
    if (freqSel === "WEEKLY" || freqSel === "WEEKLY2") {
      const ordenados = DIAS_SEMANA.map((d) => d.code).filter((c) =>
        diasSel.includes(c),
      );
      const elegidos = ordenados.length > 0 ? ordenados : [codigoDiaSemana(periodo)];
      const nombres = elegidos.map((c) => NOMBRES_DIAS[c] ?? c).join(", ");
      return freqSel === "WEEKLY2" ? `Cada 2 semanas · ${nombres}` : `Semanal · ${nombres}`;
    }
    const dia = Math.min(31, Math.max(1, Math.trunc(Number(diaMes) || 1)));
    return freqSel === "MONTHLY" ? `Mensual · día ${dia}` : `Anual · día ${dia}`;
  });

  async function confirmarRecurrencia(event?: SubmitEvent): Promise<void> {
    event?.preventDefault();
    if (guardandoRrule) return;
    errorRrule = "";
    if (freqSel === "WEEKLY" || freqSel === "WEEKLY2") {
      if (diasSel.length === 0) {
        errorRrule = "Elegí al menos un día de la semana.";
        return;
      }
    }
    if (freqSel === "MONTHLY" || freqSel === "YEARLY") {
      const n = Number(diaMes);
      if (!Number.isInteger(n) || n < 1 || n > 31) {
        errorRrule = "Día del mes inválido (1–31).";
        return;
      }
    }
    guardandoRrule = true;
    const rrule = construirRrule();
    const err = await onCambiarRrule(rrule);
    guardandoRrule = false;
    if (err) {
      errorRrule = err;
      return;
    }
    expandida = false;
  }
</script>

<svelte:window
  onkeydown={(e) => {
    if (expandida && e.key === "Escape") {
      e.preventDefault();
      cancelarRecurrencia();
    }
  }}
/>

<div>
  <div
    data-testid={`task-${tarea.id}`}
    class="grid min-h-11 items-center gap-3 pl-10 pr-4 py-2"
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
          {#if editable}
            <button
              type="button"
              data-testid={`task-expand-${tarea.id}`}
              aria-label={`Configurar recurrencia de ${tarea.nombre}`}
              title="Recurrencia"
              aria-expanded={expandida}
              disabled={ocupado}
              onclick={() => {
                if (expandida) cancelarRecurrencia();
                else abrirRecurrencia();
              }}
              class="flex h-6 w-6 shrink-0 items-center justify-center rounded-md p-0 text-muted hover:bg-surface-hover hover:text-fg active:scale-[0.97] disabled:opacity-40"
            >
              <svg
                class="h-3.5 w-3.5 transition-transform duration-150 {expandida ? 'rotate-90' : ''}"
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
          <span
            class="line-clamp-2 min-w-0 flex-1 text-sm {tarea.archivada
              ? 'text-muted'
              : 'text-fg'}"
          >{tarea.nombre}</span>
          {#if editable && tarea.archivada}
            <span
              data-testid={`task-archivada-${tarea.id}`}
              class="shrink-0 rounded-md bg-surface-hover px-1.5 py-0.5 text-xs text-muted"
            >Archivada</span>
          {/if}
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
              aria-label={`${tarea.archivada ? `Restaurar tarea ${tarea.nombre}` : `Archivar tarea ${tarea.nombre}`}`}
              title={tarea.archivada ? `Restaurar ${tarea.nombre}` : `Archivar ${tarea.nombre}`}
              disabled={ocupado}
              onclick={() => {
                void archivar();
              }}
              class="flex h-6 w-6 shrink-0 items-center justify-center rounded-md p-0 text-muted hover:bg-surface-hover hover:text-fg active:scale-[0.97] disabled:opacity-40"
            >
              <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h18" /><path d="M5 5v13a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V5" /><path d="M9 9h6v4H9z" /></svg>
            </button>
            {#if tarea.eliminable}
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
      {#if ocurre(tarea.rrule, d.iso)}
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
      {:else}
        <span class="mx-auto block h-6 w-6" aria-hidden="true"></span>
      {/if}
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

  {#if editable && expandida}
    <div
      data-testid={`recurrencia-${tarea.id}`}
      class="border-t border-line-weak bg-surface-hover px-4 py-3"
    >
      <form
        class="flex flex-wrap items-center gap-3"
        onsubmit={confirmarRecurrencia}
      >
        <label class="flex flex-col gap-1">
          <span class="text-xs font-medium text-fg">Frecuencia</span>
          <select
            aria-label={`Frecuencia de ${tarea.nombre}`}
            bind:value={freqSel}
            class="h-8 rounded-lg bg-surface px-2 pr-8 text-xs text-fg outline outline-1 -outline-offset-1 outline-line-weak hover:outline-line-strong focus:outline-brand"
          >
            <option value="DAILY">Diaria</option>
            <option value="WEEKLY">Semanal</option>
            <option value="WEEKLY2">Cada 2 semanas</option>
            <option value="MONTHLY">Mensual</option>
            <option value="YEARLY">Anual</option>
          </select>
        </label>

        {#if freqSel === "WEEKLY" || freqSel === "WEEKLY2"}
          <div
            class="flex flex-col gap-1"
            role="group"
            aria-label={`Días de la semana de ${tarea.nombre}`}
          >
            <span class="text-xs font-medium text-fg">Días</span>
            <div class="flex flex-wrap items-center gap-1">
              {#each DIAS_SEMANA as d (d.code)}
                <label
                  class="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border border-line-weak bg-surface px-1.5 text-xs text-muted hover:bg-surface-hover"
                >
                  <input
                    type="checkbox"
                    aria-label={d.nombre}
                    checked={diasSel.includes(d.code)}
                    onchange={() => toggleDia(d.code)}
                    class="h-3.5 w-3.5 accent-brand"
                  />
                  <span>{d.label}</span>
                </label>
              {/each}
            </div>
          </div>
        {/if}

        {#if freqSel === "MONTHLY" || freqSel === "YEARLY"}
          <label class="flex flex-col gap-1">
            <span class="text-xs font-medium text-fg">Día del mes</span>
            <input
              type="number"
              min="1"
              max="31"
              aria-label={`Día del mes de ${tarea.nombre}`}
              bind:value={diaMes}
              class="h-8 w-20 rounded-lg bg-surface px-2 text-xs text-fg outline outline-1 -outline-offset-1 outline-line-weak hover:outline-line-strong focus:outline-brand"
            />
          </label>
        {/if}

        <p data-testid="rrule-resumen" class="min-w-0 flex-1 truncate text-xs text-muted">
          {resumenRrule}
        </p>

        <div class="flex shrink-0 items-center gap-1">
          <button
            type="submit"
            disabled={guardandoRrule}
            aria-label={`Guardar recurrencia de ${tarea.nombre}`}
            class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand p-0 text-sm font-medium text-on-brand hover:brightness-110 active:scale-[0.97] disabled:opacity-60"
          >✓</button>
          <button
            type="button"
            disabled={guardandoRrule}
            aria-label={`Cancelar recurrencia de ${tarea.nombre}`}
            onclick={cancelarRecurrencia}
            class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg p-0 text-xs font-medium text-muted hover:bg-surface-hover hover:text-fg active:scale-[0.97] disabled:opacity-40"
          >×</button>
        </div>
      </form>
      {#if errorRrule}
        <p
          data-testid={`rrule-error-${tarea.id}`}
          class="mt-1 text-xs text-danger"
          role="alert"
        >{errorRrule}</p>
      {/if}
    </div>
  {/if}
</div>
