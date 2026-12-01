<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import {
    cargarEstados,
    ESTADOS,
    estiloEstado,
    nombreDeEstado,
    nombresDeEstados,
    type Estado,
    type Reserva,
  } from "./lib/reservas";
  import CalendarioReservas from "./lib/CalendarioReservas.svelte";
  import { autoGrow } from "./lib/autoGrow";
  import Hora24 from "./lib/Hora24.svelte";
  import InputTelefono from "./lib/InputTelefono.svelte";
  // Look vanilla de FullCalendar (como los demos): theme forma + paleta blue.
  // Estos imports van DESPUÉS de app.css (ver app.css: cascade a propósito).
  import "fullcalendar/skeleton.css";
  import "fullcalendar/themes/forma/theme.css";
  import "fullcalendar/themes/forma/palettes/blue.css";

  let reservas = $state<Reserva[]>([]);
  let fuente = $state("cargando…");
  /** Estados para la leyenda: el fallback base hasta que cargue la lista
   * configurable del backend (T5). */
  let leyenda = $state<Estado[]>(ESTADOS);
  let seleccionada = $state<Reserva | null>(null);
  /** "editar" con la reserva clickeada, "crear" con fecha/hora precargadas. */
  let modo = $state<"editar" | "crear" | null>(null);
  /** Borrador editable del panel: sólo viaja al backend al guardar (S10). */
  let draft = $state({
    nombre: "",
    telefono: "",
    fecha: "",
    hora: "",
    personas: 2,
    estado: "pendiente" as Estado,
    detalles: "",
    enviar_recordatorio: true,
  } | null);
  let guardando = $state(false);
  /** Baja en dos clicks, sin window.confirm (mismo criterio del iframe). */
  let confirmandoEliminar = $state(false);
  let confirmarTimer: ReturnType<typeof setTimeout> | undefined;

  /** Aviso único y efímero, como en el iframe. */
  let toast = $state<{ texto: string; tipo: "ok" | "err" } | null>(null);
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  function avisar(texto: string, tipo: "ok" | "err" = "ok") {
    toast = { texto, tipo };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toast = null), 4000);
  }

  // --- calendario: carga + escritura ---

  let rangoActual = $state<{ inicio: string; fin: string } | null>(null);
  /** true cuando el origen de datos es la API (no el demo): habilita escritura. */
  let usandoAPI = $state(false);
  const POLL_MS = 20_000;
  let pollTimer: ReturnType<typeof setInterval> | undefined;

  async function cargarReservas() {
    // Rango visible ampliado (±2 meses alrededor) para cubrir navegación
    // rápida entre vistas antes del próximo datesSet.
    const params = new URLSearchParams();
    if (rangoActual) {
      const ini = new Date(rangoActual.inicio);
      ini.setMonth(ini.getMonth() - 2);
      const fin = new Date(rangoActual.fin);
      fin.setMonth(fin.getMonth() + 2);
      const iso = (d: Date) => d.toISOString().slice(0, 10);
      params.set("fecha_desde", iso(ini));
      params.set("fecha_hasta", iso(fin));
    }
    try {
      const res = await fetch(`/api/reservas?${params}`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          reservas = data;
          usandoAPI = true;
          fuente = data.length > 0 ? `${data.length} reservas` : "0 reservas";
          // Si la reserva editada está abierta en el panel, refrescala.
          if (seleccionada && modo === "editar") {
            const fresca = data.find((r: Reserva) => r.id === seleccionada!.id);
            if (fresca) seleccionada = fresca;
          }
        }
      }
    } catch {
      fuente = "sin conexión con la API";
    }
  }

  function cargarDraft(r: Reserva) {
    draft = {
      nombre: r.nombre,
      telefono: r.telefono,
      fecha: r.fecha,
      hora: hhmm(r.hora),
      personas: r.personas,
      estado: r.estado,
      detalles: r.detalles ?? "",
      enviar_recordatorio: r.enviar_recordatorio ?? true,
    };
  }

  function abrir(r: Reserva) {
    seleccionada = r;
    modo = "editar";
    cargarDraft(r);
    confirmandoEliminar = false;
  }

  /** Alta desde el calendario (click/select en un día, S10): 21:00 como
   * hora de arranque del turno noche del bar — se edita en el form. */
  function abrirCrear(fecha: string) {
    seleccionada = null;
    modo = "crear";
    draft = {
      nombre: "",
      telefono: "",
      fecha,
      hora: "21:00",
      personas: 2,
      estado: "pendiente",
      detalles: "",
      enviar_recordatorio: true,
    };
    confirmandoEliminar = false;
  }

  function cerrar() {
    seleccionada = null;
    modo = null;
    draft = null;
    confirmandoEliminar = false;
  }

  function reemplazarLocal(actualizada: Reserva) {
    const i = reservas.findIndex((r) => r.id === actualizada.id);
    if (i >= 0) reservas[i] = actualizada;
    else reservas = [...reservas, actualizada];
    if (seleccionada?.id === actualizada.id) {
      seleccionada = actualizada;
      cargarDraft(actualizada);
    }
  }

  /** PUT (crear) o PATCH (editar) del borrador — S10, misma UX del iframe
   * pero contra la API autenticada (/api/reservas). */
  async function guardar() {
    if (!draft || guardando || !usandoAPI) return;
    guardando = true;
    try {
      const cuerpo = JSON.stringify({
        nombre: draft.nombre,
        // El teléfono viaja siempre: POST en creación y PATCH en edición —
        // todos los datos del panel son modificables (FIX: el teléfono
        // quedó read-only sin un porqué; el backend ya lo acepta y
        // normaliza al E.164).
        telefono: draft.telefono,
        fecha: draft.fecha,
        hora: draft.hora,
        personas: draft.personas,
        estado: draft.estado,
        detalles: draft.detalles || null,
        enviar_recordatorio: draft.enviar_recordatorio,
      });
      const url = modo === "crear" ? "/api/reservas" : `/api/reservas/${seleccionada?.id}`;
      const res = await fetch(url, {
        method: modo === "crear" ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: cuerpo,
      });
      if (res.ok) {
        const guardada = await res.json();
        avisar(modo === "crear" ? "reserva creada" : "reserva guardada");
        reemplazarLocal(guardada);
        if (modo === "crear") cerrar();
      } else {
        const data = await res.json().catch(() => null);
        const msjs = (data?.detail ?? [])
          .map((e: { loc?: (string | number)[]; msg?: string }) => {
            const campo = e.loc?.filter((p) => p !== "body").join(".") ?? "";
            return campo ? `${campo}: ${e.msg ?? ""}` : (e.msg ?? "");
          })
          .filter(Boolean);
        avisar(msjs.length ? msjs.join(" · ") : `error al guardar (${res.status})`, "err");
      }
    } catch {
      avisar("sin conexión con la API", "err");
    } finally {
      guardando = false;
    }
  }

  /** DELETE en dos clicks dentro del panel (S10, baja como en el iframe). */
  async function eliminar() {
    if (!seleccionada || guardando) return;
    if (!confirmandoEliminar) {
      confirmandoEliminar = true;
      clearTimeout(confirmarTimer);
      confirmarTimer = setTimeout(() => (confirmandoEliminar = false), 4000);
      return;
    }
    guardando = true;
    const id = seleccionada.id;
    try {
      const res = await fetch(`/api/reservas/${id}`, { method: "DELETE" });
      if (res.status === 204) {
        avisar(`reserva #${id} eliminada`);
        reservas = reservas.filter((r) => r.id !== id);
        cerrar();
      } else {
        avisar(`no se pudo eliminar la reserva #${id} (${res.status})`, "err");
      }
    } catch {
      avisar("sin conexión con la API", "err");
    } finally {
      guardando = false;
    }
  }

  /** S9: abre la conversación de Chatwoot donde se gestionó la reserva. */
  async function abrirChat(r: Reserva) {
    try {
      const res = await fetch(`/api/reservas/${r.id}/chat`);
      if (!res.ok) {
        avisar(`no se pudo buscar el chat (${res.status})`, "err");
        return;
      }
      const body = await res.json();
      if (body.url) window.open(body.url, "_blank", "noopener");
      else avisar(body.motivo ?? "conversación no encontrada", "err");
    } catch {
      avisar("sin conexión con la API", "err");
    }
  }

  /** Drag para reprogramar: persiste fecha/hora y refresca el panel. */
  async function reprogramar(id: number, fecha: string, hora: string) {
    if (!usandoAPI) return;
    try {
      const res = await fetch(`/api/reservas/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fecha, hora }),
      });
      if (res.ok) {
        avisar(`reserva #${id} → ${fecha} ${hora}`);
        reemplazarLocal(await res.json());
      } else {
        avisar(`no se pudo mover la reserva #${id} (${res.status})`, "err");
        await cargarReservas();
      }
    } catch {
      avisar("sin conexión con la API", "err");
      await cargarReservas();
    }
  }

  function hhmm(h: string): string {
    return h.slice(0, 5);
  }

  onMount(async () => {
    // T5: la lista configurable de estados alimenta la leyenda y los
    // colores; el fallback base cubre el fallo del fetch.
    if (await cargarEstados("/api/estados")) leyenda = nombresDeEstados();
    await cargarReservas();
    // (2) Polling: todos en la oficina ven cambios sin tocar nada.
    pollTimer = setInterval(cargarReservas, POLL_MS);
  });

  // Limpieza del polling al desmontar (evita fetches zombis en dev con HMR).
  onDestroy(() => {
    clearInterval(pollTimer);
    clearTimeout(toastTimer);
    clearTimeout(confirmarTimer);
  });
</script>

<!-- L14: layout de alto fijo — header + leyenda fijos, el resto scrollea
por dentro de cada columna; nada se sale del viewport. Sin padding ni gap:
los paneles quedan pegados entre sí y a los bordes, esquinas rectas. -->
<div class="flex h-screen flex-col overflow-hidden">
<header class="flex items-baseline gap-3 px-5 py-3 border-b border-line">
  <span class="text-xl font-semibold tracking-wide">Losco</span>
  <span class="text-sm text-muted">Reservas</span>
  <span class="ml-auto text-xs font-medium rounded-full px-2.5 py-1 bg-brand-soft text-brand-text">{fuente}</span>
</header>

<div class="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2 border-b border-line-weak">
  {#each leyenda as estado}
    <span class="inline-flex items-center gap-1.5 text-xs text-muted">
      <i class="w-3 h-3 rounded-sm inline-block" style="background: {estiloEstado(estado).bg}"></i>{estiloEstado(estado).label}
    </span>
  {/each}
</div>

<main class="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
  <div class="flex min-h-0 min-w-0 flex-1 flex-col border border-line bg-surface">
    <CalendarioReservas
    {reservas}
    estados={leyenda}
    onDatesSet={(inicio, fin) => {
      // (1) Refetch al navegar: cada cambio de vista/fecha trae el rango fresco.
      rangoActual = { inicio, fin };
      cargarReservas();
    }}
    onDateClick={(f) => abrirCrear(f)}
    onDateSelect={(ini) => abrirCrear(ini)}
    onEventClick={(r) => abrir(r)}
    onEventDrop={(r, f, h) => reprogramar(r.id, f, h)}
    onEventResize={(r, h) => avisar(`la reserva no tiene hora de fin: ${r.nombre} termina ${h} (sin persistir)`, "err")}
    />
  </div>

  <aside class="flex w-full shrink-0 flex-col lg:w-80 lg:overflow-y-auto">
    {#if toast}
      <div
        class="rounded-lg px-3 py-2 text-sm {toast.tipo === 'ok' ? 'text-ok-text bg-ok-surface' : 'text-danger-text bg-danger-surface'}"
        role="status"
      >{toast.texto}</div>
    {/if}

    {#if draft}
      <div class="border border-line p-4 shadow-sm bg-surface">
        <div class="flex items-baseline justify-between gap-2">
          <h3 class="text-base font-semibold">
            {#if modo === "crear"}Nueva reserva{:else}Reserva Nº {seleccionada?.id}{/if}
          </h3>
          <button
            type="button"
            class="text-xs rounded px-2 py-0.5 border border-line-strong hover:bg-surface-hover text-muted"
            onclick={cerrar}
          >Cerrar</button>
        </div>
        <form
          class="mt-3 grid grid-cols-2 gap-3 text-sm"
          onsubmit={(e) => { e.preventDefault(); guardar(); }}
        >
          <label class="col-span-2 flex flex-col gap-1">
            <span class="text-muted">Nombre</span>
            <input class="rounded border border-line-strong bg-surface text-fg px-2 py-1" type="text" bind:value={draft.nombre} required />
          </label>
          <!-- for= al input tel: un <label> que ENVUELVE al widget
          reenvía el click del título al primer activable del widget (la
          banderita) y abre el dropdown — bug reparado. -->
          <label class="col-span-2 flex flex-col gap-1" for="tel-dashboard">
            <span class="text-muted">Teléfono</span>
            <InputTelefono bind:value={draft.telefono} inputId="tel-dashboard" />
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-muted">Fecha</span>
            <input class="rounded border border-line-strong bg-surface text-fg px-2 py-1" type="date" bind:value={draft.fecha} required />
          </label>
          <!-- div (no label): el control tiene DOS selects y cada uno lleva
          su propio aria-label; un <label> que envuelve ambos rotula sólo al
          primero. -->
          <div class="flex flex-col gap-1">
            <span class="text-muted">Hora</span>
            <!-- 24 hs siempre: el picker nativo toma el formato del locale
            del navegador (AM/PM en en-US) y no se puede fijar. -->
            <Hora24 bind:value={draft.hora} />
          </div>
          <label class="flex flex-col gap-1">
            <span class="text-muted">Personas</span>
            <input class="rounded border border-line-strong bg-surface text-fg px-2 py-1" type="number" min="1" max="200" bind:value={draft.personas} required />
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-muted">Estado</span>
            <select class="rounded border border-line-strong bg-surface text-fg px-2 py-1" bind:value={draft.estado}>
              {#each leyenda as e}
                <option value={e}>{nombreDeEstado(e)}</option>
              {/each}
            </select>
          </label>
          <label class="col-span-2 flex flex-col gap-1">
            <span class="text-muted">Detalles</span>
            <!-- Descripción libre: textarea con alto automático (envuelve
            el texto y crece con el contenido). maxlength = límite real
            del backend (app/schemas.py). -->
            <textarea
              class="rounded border border-line-strong bg-surface text-fg px-2 py-1 resize-none"
              rows="1"
              maxlength="2000"
              bind:value={draft.detalles}
              use:autoGrow
              placeholder="ej. cumpleaños, mesa cerca de la ventana…"
            ></textarea>
          </label>
          <label class="col-span-2 flex items-center gap-2">
            <input type="checkbox" bind:checked={draft.enviar_recordatorio} />
            <span class="text-muted">Enviar recordatorio por WhatsApp</span>
          </label>
          <div class="col-span-2 flex gap-2">
            <button
              type="submit"
              class="flex-1 rounded bg-brand px-3 py-1.5 font-medium text-on-brand hover:bg-brand-hover disabled:opacity-50"
              disabled={guardando}
            >{guardando ? "Guardando…" : modo === "crear" ? "Crear reserva" : "Guardar"}</button>
            {#if modo === "editar"}
              <button
                type="button"
                class="rounded border px-3 py-1.5 font-medium disabled:opacity-50 {confirmandoEliminar ? 'border-danger bg-danger text-on-brand' : 'border-danger-soft bg-danger-surface text-danger-text hover:bg-danger-soft'}"
                onclick={eliminar}
                disabled={guardando}
              >{confirmandoEliminar ? "¿Seguro? Click de nuevo" : "Eliminar"}</button>
            {/if}
          </div>
        </form>
        {#if modo === "editar" && seleccionada}
          <button
            type="button"
            class="mt-2 w-full rounded border border-line-strong bg-surface text-fg px-3 py-1.5 text-sm font-medium hover:bg-surface-hover"
            onclick={() => abrirChat(seleccionada!)}
          >Abrir chat en Chatwoot</button>
        {/if}
      </div>
    {:else}
      <p class="text-sm text-faint italic px-1">
        Click en un evento para editarlo · click en un día para crear una reserva.
      </p>
    {/if}
  </aside>
</main>
</div>

<!-- S8 (L10): icono de engranaje, lado izquierdo abajo → /settings -->
<a
  href="/settings"
  class="fixed bottom-4 left-4 z-40 flex h-11 w-11 items-center justify-center rounded-full border border-line bg-surface shadow-md hover:bg-surface-hover active:bg-surface-active"
  title="Configuración"
  aria-label="Configuración"
>
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="h-5 w-5 text-muted">
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
</a>
