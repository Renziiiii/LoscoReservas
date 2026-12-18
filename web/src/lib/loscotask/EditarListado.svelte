<script lang="ts">
  /**
   * Editar listado (T5, S13): diálogo de CRUD admin sobre las áreas, tareas
   * y responsables de LoscoTask. El orden por usuario vive fuera de acá
   * (flechas en el panel); este diálogo sólo usa los endpoints de la API.
   */
  import { onMount } from "svelte";
  import {
    detalleError,
    type ApiArea,
    type ApiPersona,
  } from "./api";

  interface Props {
    open: boolean;
    areas: ApiArea[];
    onClose: () => void;
    onReload: () => Promise<void>;
  }
  let { open, areas, onClose, onReload }: Props = $props();

  /** Paleta fija de colores de área (incluye los del prototipo). */
  const PALETA = [
    { nombre: "Caja", color: "#e54666" },
    { nombre: "Salón PB", color: "#0eb39e" },
    { nombre: "Salón PA", color: "#7eb6ff" },
    { nombre: "Ambiente", color: "#ffd60a" },
    { nombre: "Barra", color: "#2781f6" },
    { nombre: "Neutro", color: "#94a3b8" },
  ];

  let personas = $state<ApiPersona[]>([]);
  let errorGeneral = $state("");
  let errorArea = $state<Record<number, string>>({});
  let errorTarea = $state<Record<number, string>>({});
  let nombresArea = $state<Record<number, string>>({});
  let coloresArea = $state<Record<number, string>>({});
  let edicionTarea = $state<Record<number, { nombre: string; resp: string; area_id: number }>>({});
  let nuevaTarea = $state<Record<number, { nombre: string; resp: string }>>({});
  let nuevoNombreArea = $state("");
  let colorNuevo = $state(PALETA[0].color);
  let guardando = $state(false);

  // Mantiene los inputs sincronizados con lo que devuelve la API.
  $effect(() => {
    const nombres: Record<number, string> = {};
    const colores: Record<number, string> = {};
    const tareas: Record<number, { nombre: string; resp: string; area_id: number }> = {};
    for (const area of areas) {
      nombres[area.id] = area.nombre;
      colores[area.id] = area.color ?? PALETA[0].color;
      for (const t of area.tareas) {
        tareas[t.id] = { nombre: t.nombre, resp: t.resp ?? "", area_id: t.area_id };
      }
    }
    nombresArea = nombres;
    coloresArea = colores;
    edicionTarea = tareas;
  });

  onMount(async () => {
    try {
      const res = await fetch("/api/tareas/personas");
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) personas = data;
      }
    } catch {
      // sin API: los selects de responsable quedan sólo con "Sin responsable"
    }
  });

  async function pedir(
    url: string,
    method: string,
    body?: unknown,
  ): Promise<{ ok: boolean; data: unknown; status: number }> {
    try {
      const res = await fetch(url, {
        method,
        headers: body !== undefined ? { "Content-Type": "application/json" } : {},
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => null);
      return { ok: res.ok, data, status: res.status };
    } catch {
      return { ok: false, data: null, status: 0 };
    }
  }

  function mensajeFallo(data: unknown, status: number): string {
    if (status === 0) return "Sin conexión con la API.";
    return detalleError(data, status);
  }

  async function crearArea(event: SubmitEvent) {
    event.preventDefault();
    if (guardando) return;
    const nombre = nuevoNombreArea.trim();
    if (!nombre) {
      errorGeneral = "El nombre del área es obligatorio.";
      return;
    }
    guardando = true;
    errorGeneral = "";
    const r = await pedir("/api/tareas/areas", "POST", { nombre, color: colorNuevo });
    guardando = false;
    if (!r.ok) {
      errorGeneral = mensajeFallo(r.data, r.status);
      return;
    }
    nuevoNombreArea = "";
    await onReload();
  }

  async function guardarArea(id: number) {
    if (guardando) return;
    guardando = true;
    const { [id]: _err, ...resto } = errorArea;
    errorArea = resto;
    const r = await pedir(`/api/tareas/areas/${id}`, "PATCH", {
      nombre: (nombresArea[id] ?? "").trim(),
      color: coloresArea[id] ?? null,
    });
    guardando = false;
    if (!r.ok) {
      errorArea = { ...errorArea, [id]: mensajeFallo(r.data, r.status) };
      return;
    }
    await onReload();
  }

  async function eliminarArea(id: number) {
    if (guardando) return;
    guardando = true;
    const { [id]: _err, ...resto } = errorArea;
    errorArea = resto;
    const r = await pedir(`/api/tareas/areas/${id}`, "DELETE");
    guardando = false;
    if (!r.ok) {
      errorArea = { ...errorArea, [id]: mensajeFallo(r.data, r.status) };
      return;
    }
    await onReload();
  }

  async function crearTarea(areaId: number) {
    if (guardando) return;
    const borrador = nuevaTarea[areaId] ?? { nombre: "", resp: "" };
    const nombre = borrador.nombre.trim();
    if (!nombre) {
      errorArea = { ...errorArea, [areaId]: "El nombre de la tarea es obligatorio." };
      return;
    }
    guardando = true;
    const { [areaId]: _err, ...resto } = errorArea;
    errorArea = resto;
    const r = await pedir("/api/tareas/tareas", "POST", {
      area_id: areaId,
      nombre,
      resp: borrador.resp || null,
    });
    guardando = false;
    if (!r.ok) {
      errorArea = { ...errorArea, [areaId]: mensajeFallo(r.data, r.status) };
      return;
    }
    nuevaTarea = { ...nuevaTarea, [areaId]: { nombre: "", resp: "" } };
    await onReload();
  }

  async function guardarTarea(tareaId: number) {
    if (guardando) return;
    const ed = edicionTarea[tareaId];
    if (!ed) return;
    guardando = true;
    const { [tareaId]: _err, ...resto } = errorTarea;
    errorTarea = resto;
    const r = await pedir(`/api/tareas/tareas/${tareaId}`, "PATCH", {
      nombre: ed.nombre.trim(),
      resp: ed.resp || null,
      area_id: Number(ed.area_id),
    });
    guardando = false;
    if (!r.ok) {
      errorTarea = { ...errorTarea, [tareaId]: mensajeFallo(r.data, r.status) };
      return;
    }
    await onReload();
  }

  async function eliminarTarea(tareaId: number) {
    if (guardando) return;
    guardando = true;
    const { [tareaId]: _err, ...resto } = errorTarea;
    errorTarea = resto;
    const r = await pedir(`/api/tareas/tareas/${tareaId}`, "DELETE");
    guardando = false;
    if (!r.ok) {
      errorTarea = { ...errorTarea, [tareaId]: mensajeFallo(r.data, r.status) };
      return;
    }
    await onReload();
  }

  function cambiarCampoTarea(
    tareaId: number,
    campo: "nombre" | "resp" | "area_id",
    valor: string | number,
  ) {
    const actual = edicionTarea[tareaId];
    if (!actual) return;
    edicionTarea = {
      ...edicionTarea,
      [tareaId]: { ...actual, [campo]: valor },
    };
  }

  function cambiarNuevaTarea(
    areaId: number,
    campo: "nombre" | "resp",
    valor: string,
  ) {
    const actual = nuevaTarea[areaId] ?? { nombre: "", resp: "" };
    nuevaTarea = { ...nuevaTarea, [areaId]: { ...actual, [campo]: valor } };
  }
</script>

{#if open}
  <div
    class="fixed inset-0 z-40 bg-black/40 backdrop-blur-[4px]"
    aria-hidden="true"
    onclick={onClose}
  ></div>
  <div
    role="dialog"
    aria-modal="true"
    aria-label="Editar listado"
    class="fixed inset-y-3 end-3 z-50 flex w-[min(46rem,calc(100vw-1.5rem))] flex-col rounded-xl border border-line-weak bg-surface shadow-lg outline outline-1 outline-line-weak"
  >
    <div class="flex items-center justify-between border-b border-line-weak px-6 py-5">
      <h2 class="text-base font-medium text-fg">Editar listado</h2>
      <button
        type="button"
        aria-label="Cerrar"
        onclick={onClose}
        class="flex h-8 w-8 items-center justify-center rounded-lg p-0 text-muted hover:bg-surface-hover hover:text-fg active:scale-[0.97]"
      >
        <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </div>

    <div class="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 py-5">
      {#if errorGeneral}
        <p class="rounded-lg bg-danger-surface px-3 py-2 text-sm text-danger-text" role="alert">
          {errorGeneral}
        </p>
      {/if}

      <section class="space-y-3">
        <h3 class="text-sm font-medium text-fg">Áreas</h3>

        {#each areas as area (area.id)}
          <div
            data-testid={`edit-area-${area.id}`}
            class="space-y-3 rounded-lg border border-line-weak p-4"
          >
            <div class="flex flex-wrap items-end gap-2">
              <label class="flex min-w-0 flex-1 flex-col gap-1 text-xs font-medium text-fg">
                Nombre del área
                <input
                  type="text"
                  maxlength="120"
                  value={nombresArea[area.id] ?? area.nombre}
                  oninput={(e) =>
                    (nombresArea = {
                      ...nombresArea,
                      [area.id]: (e.currentTarget as HTMLInputElement).value,
                    })}
                  class="h-10 min-w-0 rounded-lg bg-surface px-3 text-sm text-fg outline outline-1 -outline-offset-1 outline-line-weak hover:outline-line-strong focus:outline-brand"
                />
              </label>
              <label class="flex flex-col gap-1 text-xs font-medium text-fg">
                Color
                <select
                  aria-label={`Color de ${area.nombre}`}
                  value={coloresArea[area.id] ?? area.color ?? PALETA[0].color}
                  onchange={(e) =>
                    (coloresArea = {
                      ...coloresArea,
                      [area.id]: (e.currentTarget as HTMLSelectElement).value,
                    })}
                  class="h-10 rounded-lg bg-surface px-3 text-sm text-fg outline outline-1 -outline-offset-1 outline-line-weak hover:outline-line-strong focus:outline-brand"
                >
                  {#if !PALETA.some((p) => p.color === (coloresArea[area.id] ?? area.color))}
                    <option value={coloresArea[area.id] ?? area.color ?? ""}>
                      Color actual
                    </option>
                  {/if}
                  {#each PALETA as p (p.color)}
                    <option value={p.color}>{p.nombre}</option>
                  {/each}
                </select>
              </label>
              <button
                type="button"
                aria-label={`Guardar área ${area.nombre}`}
                disabled={guardando}
                onclick={() => guardarArea(area.id)}
                class="inline-flex h-10 items-center rounded-lg bg-brand px-4 text-sm font-medium text-on-brand hover:brightness-110 active:scale-[0.97] disabled:opacity-60"
              >Guardar</button>
              <button
                type="button"
                aria-label={`Eliminar área ${area.nombre}`}
                disabled={guardando}
                onclick={() => eliminarArea(area.id)}
                class="inline-flex h-10 items-center rounded-lg bg-danger px-4 text-sm font-medium text-white hover:brightness-110 active:scale-[0.97] disabled:opacity-60"
              >Eliminar</button>
            </div>

            {#if errorArea[area.id]}
              <p
                data-testid={`area-mensaje-${area.id}`}
                class="text-xs text-danger-text"
                role="alert"
              >{errorArea[area.id]}</p>
            {/if}

            <div class="space-y-2 border-t border-line-weak pt-3">
              {#each area.tareas as t (t.id)}
                {@const ed = edicionTarea[t.id]}
                <div
                  data-testid={`edit-tarea-${t.id}`}
                  class="space-y-2 rounded-lg bg-surface-hover p-3"
                >
                  <div class="flex flex-wrap items-end gap-2">
                    <label class="flex min-w-0 flex-1 flex-col gap-1 text-xs font-medium text-fg">
                      Tarea
                      <input
                        type="text"
                        maxlength="120"
                        aria-label={`Nombre de la tarea ${t.nombre}`}
                        value={ed?.nombre ?? t.nombre}
                        oninput={(e) =>
                          cambiarCampoTarea(
                            t.id,
                            "nombre",
                            (e.currentTarget as HTMLInputElement).value,
                          )}
                        class="h-10 min-w-0 rounded-lg bg-surface px-3 text-sm text-fg outline outline-1 -outline-offset-1 outline-line-weak hover:outline-line-strong focus:outline-brand"
                      />
                    </label>
                    <label class="flex flex-col gap-1 text-xs font-medium text-fg">
                      Resp.
                      <select
                        aria-label={`Responsable de ${t.nombre}`}
                        value={ed?.resp ?? ""}
                        onchange={(e) =>
                          cambiarCampoTarea(
                            t.id,
                            "resp",
                            (e.currentTarget as HTMLSelectElement).value,
                          )}
                        class="h-10 rounded-lg bg-surface px-3 text-sm text-fg outline outline-1 -outline-offset-1 outline-line-weak hover:outline-line-strong focus:outline-brand"
                      >
                        <option value="">Sin responsable</option>
                        {#if (ed?.resp ?? "") && !personas.some((p) => p.nombre === (ed?.resp ?? ""))}
                          <option value={ed?.resp ?? ""}>{ed?.resp}</option>
                        {/if}
                        {#each personas as p (p.id)}
                          <option value={p.nombre}>{p.nombre}</option>
                        {/each}
                      </select>
                    </label>
                    <label class="flex flex-col gap-1 text-xs font-medium text-fg">
                      Área
                      <select
                        aria-label={`Área de ${t.nombre}`}
                        value={String(ed?.area_id ?? t.area_id)}
                        onchange={(e) =>
                          cambiarCampoTarea(
                            t.id,
                            "area_id",
                            Number((e.currentTarget as HTMLSelectElement).value),
                          )}
                        class="h-10 rounded-lg bg-surface px-3 text-sm text-fg outline outline-1 -outline-offset-1 outline-line-weak hover:outline-line-strong focus:outline-brand"
                      >
                        {#each areas as destino (destino.id)}
                          <option value={String(destino.id)}>{destino.nombre}</option>
                        {/each}
                      </select>
                    </label>
                    <button
                      type="button"
                      aria-label={`Guardar tarea ${t.nombre}`}
                      disabled={guardando}
                      onclick={() => guardarTarea(t.id)}
                      class="inline-flex h-10 items-center rounded-lg bg-brand px-3 text-sm font-medium text-on-brand hover:brightness-110 active:scale-[0.97] disabled:opacity-60"
                    >Guardar</button>
                    <button
                      type="button"
                      aria-label={`Eliminar tarea ${t.nombre}`}
                      disabled={guardando}
                      onclick={() => eliminarTarea(t.id)}
                      class="inline-flex h-10 items-center rounded-lg bg-danger px-3 text-sm font-medium text-white hover:brightness-110 active:scale-[0.97] disabled:opacity-60"
                    >Eliminar</button>
                  </div>
                  {#if errorTarea[t.id]}
                    <p class="text-xs text-danger-text" role="alert">{errorTarea[t.id]}</p>
                  {/if}
                </div>
              {/each}

              <div class="flex flex-wrap items-end gap-2 pt-1">
                <label class="flex min-w-0 flex-1 flex-col gap-1 text-xs font-medium text-fg">
                  Nueva tarea
                  <input
                    type="text"
                    maxlength="120"
                    aria-label={`Nueva tarea en ${area.nombre}`}
                    placeholder="Ej: Barrer terraza"
                    value={nuevaTarea[area.id]?.nombre ?? ""}
                    oninput={(e) =>
                      cambiarNuevaTarea(
                        area.id,
                        "nombre",
                        (e.currentTarget as HTMLInputElement).value,
                      )}
                    class="h-10 min-w-0 rounded-lg bg-surface px-3 text-sm text-fg outline outline-1 -outline-offset-1 outline-line-weak hover:outline-line-strong focus:outline-brand"
                  />
                </label>
                <label class="flex flex-col gap-1 text-xs font-medium text-fg">
                  Resp.
                  <select
                    aria-label={`Responsable de la nueva tarea en ${area.nombre}`}
                    value={nuevaTarea[area.id]?.resp ?? ""}
                    onchange={(e) =>
                      cambiarNuevaTarea(
                        area.id,
                        "resp",
                        (e.currentTarget as HTMLSelectElement).value,
                      )}
                    class="h-10 rounded-lg bg-surface px-3 text-sm text-fg outline outline-1 -outline-offset-1 outline-line-weak hover:outline-line-strong focus:outline-brand"
                  >
                    <option value="">Sin responsable</option>
                    {#each personas as p (p.id)}
                      <option value={p.nombre}>{p.nombre}</option>
                    {/each}
                  </select>
                </label>
                <button
                  type="button"
                  aria-label={`Agregar tarea en ${area.nombre}`}
                  disabled={guardando}
                  onclick={() => crearTarea(area.id)}
                  class="inline-flex h-10 items-center rounded-lg bg-brand px-4 text-sm font-medium text-on-brand hover:brightness-110 active:scale-[0.97] disabled:opacity-60"
                >Agregar tarea</button>
              </div>
            </div>
          </div>
        {/each}
      </section>

      <section>
        <form
          class="space-y-3 rounded-lg border border-line-weak p-4"
          onsubmit={crearArea}
        >
          <h3 class="text-sm font-medium text-fg">Nueva área</h3>
          <div class="flex flex-wrap items-end gap-2">
            <label class="flex min-w-0 flex-1 flex-col gap-1 text-xs font-medium text-fg">
              Nombre
              <input
                type="text"
                maxlength="120"
                aria-label="Nombre del área nueva"
                placeholder="Ej: Terraza"
                bind:value={nuevoNombreArea}
                class="h-10 min-w-0 rounded-lg bg-surface px-3 text-sm text-fg outline outline-1 -outline-offset-1 outline-line-weak hover:outline-line-strong focus:outline-brand"
              />
            </label>
            <div class="flex flex-col gap-1">
              <span class="text-xs font-medium text-fg">Color</span>
              <div class="flex items-center gap-1">
                {#each PALETA as p (p.color)}
                  <button
                    type="button"
                    aria-label={`Color ${p.color.toUpperCase()}`}
                    aria-pressed={colorNuevo === p.color}
                    title={p.nombre}
                    onclick={() => (colorNuevo = p.color)}
                    class="flex h-8 w-8 items-center justify-center rounded-lg p-0 outline outline-1 -outline-offset-1 transition active:scale-[0.97] {colorNuevo === p.color
                      ? 'bg-surface-active outline-brand'
                      : 'outline-line-weak hover:bg-surface-hover'}"
                  >
                    <span
                      class="h-3 w-3 rounded-full"
                      style={`background: ${p.color}`}
                      aria-hidden="true"
                    ></span>
                  </button>
                {/each}
              </div>
            </div>
            <button
              type="submit"
              disabled={guardando}
              class="inline-flex h-10 items-center rounded-lg bg-brand px-4 text-sm font-medium text-on-brand hover:brightness-110 active:scale-[0.97] disabled:opacity-60"
            >Agregar área</button>
          </div>
        </form>
      </section>
    </div>

    <div class="flex items-center justify-end border-t border-line-weak px-6 py-4">
      <button
        type="button"
        onclick={onClose}
        class="inline-flex h-10 items-center rounded-lg bg-brand-soft px-4 text-sm font-medium text-brand-text hover:bg-surface-active active:scale-[0.97]"
      >Listo</button>
    </div>
  </div>
{/if}
