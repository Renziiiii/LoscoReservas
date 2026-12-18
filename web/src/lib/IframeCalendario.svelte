<script lang="ts">
  /**
   * Vista semanal de reservas para el iframe de Chatwoot (spike del pedido
   * 10 de Valen: "espejo de la vista de calendario del dashboard con vista
   * semanal y drag, ya con los datos del contacto").
   *
   * A diferencia del dashboard, acá no hay sesión: los endpoints se
   * autorizan con la clave de embed (key en la URL) y el contacto llega
   * por el evento appContext que Chatwoot publica en el window. Es el
   * mismo mecanismo que usa el iframe de formularios (/iframe/app).
   */
  let leyenda = $state<Estado[]>(ESTADOS);

  import { onDestroy, onMount } from "svelte";
  import { fade } from "svelte/transition";
  import dayGridPlugin from "fullcalendar/daygrid";
  import timeGridPlugin from "fullcalendar/timegrid";
  import interactionPlugin from "fullcalendar/interaction";
  import formaThemePlugin from "fullcalendar/themes/forma";
  import esLocale from "fullcalendar/locales/es";
  import type { Calendar, CalendarOptions } from "fullcalendar";
  import FullCalendarHost from "./FullCalendarHost.svelte";
  import InputTelefono from "./InputTelefono.svelte";
  import InputDinero from "./InputDinero.svelte";
  import SelectEstado from "./SelectEstado.svelte";
  import {
    estadoOcupacion,
    estiloEstado,
    atenuarColor,
    coloresEstado,
    cargarEstados,
    cargarSectores,
    sectoresConfigurados,
    ubicacionesDeSector,
    ESTADOS,
    nombresDeEstados,
    totalPersonasPorDia,
    type Estado,
    type Reserva,
    type SectorConfig,
  } from "./reservas";
  import { autoGrow } from "./autoGrow";
  import "fullcalendar/skeleton.css";
  import "fullcalendar/themes/forma/theme.css";
  import "fullcalendar/themes/forma/palettes/blue.css";

  const POLL_MS = 20_000;

  let key = "";
  let contactoNombre = $state("");
  let contactoId = $state<number | null>(null);
  /** S11: editable — the contact's phone, or the number the agent
   * annotates when the Chatwoot contact has none (Instagram chats). */
  let telefono = $state("");
  /** Aviso único y efímero (no un log): el resultado de la última acción. */
  let toast = $state<{ texto: string; tipo: "ok" | "err" } | null>(null);
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  function avisar(texto: string, tipo: "ok" | "err" = "ok") {
    toast = { texto, tipo };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toast = null), 4000);
  }
  let seleccionada = $state<Reserva | null>(null);
  /** "editar" con la reserva clickeada, "crear" con fecha/hora precargadas. */
  let modo = $state<"editar" | "crear" | null>(null);
  /** T5 (S5, sector-ubicacion): el panel es un drawer superpuesto, mismo
   * patrón del dashboard (App.svelte): montado SIEMPRE, corrido con
   * `transform`, cerrado queda `inert` (sin foco ni clicks) y fuera del
   * árbol de accesibilidad. `abierto` es lo único que decide si se ve; ya
   * no hay `{#if draft}` (el formulario no se desmonta). */
  let abierto = $state(false);
  /** Borrador editable del panel: sólo viaja al backend al guardar. Nunca
   * es null justamente porque el formulario está siempre montado. */
  let draft = $state({
    nombre: "",
    fecha: "",
    hora: "",
    personas: 2,
    estado: "pendiente" as Estado,
    /** T4: slugs de sector/ubicación, "" = sin asignar (al backend viaja
     * `null`, nunca "", para que guarde NULL — ver guardar()). */
    sector: "",
    ubicacion: "",
    /** T9 (S9/S10): seña en pesos enteros (null = sin seña) y motivo
     * como etiqueta rápida; vacíos viajan `null` al backend — ver
     * guardar() y cargarDraft(). Igual que el drawer (App.svelte). */
    sena_abonada: null as number | null,
    /** Total acordado en pesos (null = sin total), junto a la seña. */
    total_acordado: null as number | null,
    motivo: "",
    detalles: "",
    enviar_recordatorio: true,
  });
  let guardando = $state(false);
  /** T4 (sector-ubicacion): sectores configurables (con sus ubicaciones)
   * para los selects del panel; queda vacío si el backend no carga la
   * lista (los selects muestran sólo "Sin asignar"). */
  let sectores = $state<SectorConfig[]>([]);
  /** Estados configurados (T5): el fallback base hasta que la llamada a
   * /iframe/estados.json llegue.Se referencia en la derivación de
   * eventos para recomputar los colores cuando llega. */
  let listaEstados = $state<Estado[]>(ESTADOS);
  /** Baja en dos clicks SIN window.confirm: los iframes de Chatwoot pueden
   * bloquear los diálogos nativos (sandbox sin allow-modals los hace
   * devolver false en silencio — por eso "el botón no hace nada"). */
  let confirmandoEliminar = $state(false);
  let confirmarTimer: ReturnType<typeof setTimeout> | undefined;

  function cargarDraft(r: Reserva) {
    draft = {
      nombre: r.nombre,
      fecha: r.fecha,
      hora: hhmm(r.hora),
      personas: r.personas,
      estado: r.estado,
      // T4: el backend guarda NULL cuando no hay; en el draft, "" = sin asignar.
      sector: r.sector ?? "",
      ubicacion: r.ubicacion ?? "",
      // T9: NULL del backend = vacío en el draft.
      sena_abonada: r.sena_abonada ?? null,
      total_acordado: r.total_acordado ?? null,
      motivo: r.motivo ?? "",
      detalles: r.detalles ?? "",
      enviar_recordatorio: r.enviar_recordatorio ?? true,
    };
    // S11: el teléfono es editable también al editar — corregirlo
    // sincroniza el contacto de Chatwoot (sólo si está vacío).
    telefono = r.telefono;
  }

  function abrir(r: Reserva) {
    seleccionada = r;
    modo = "editar";
    cargarDraft(r);
    abierto = true;
  }

  /** Alta desde el calendario (dateClick/select): mismo panel, modo crear.
   * S11: sin guardia de teléfono — el campo es editable en el formulario. */
  function abrirCrear(fecha: string, hora: string) {
    seleccionada = null;
    modo = "crear";
    draft = {
      nombre: contactoNombre || telefono,
      fecha,
      hora,
      personas: 2,
      estado: "pendiente",
      sector: "",
      ubicacion: "",
      sena_abonada: null,
      total_acordado: null,
      motivo: "",
      detalles: "",
      enviar_recordatorio: true,
    };
    confirmandoEliminar = false;
    abierto = true;
  }

  function cerrar() {
    seleccionada = null;
    modo = null;
    abierto = false;
    confirmandoEliminar = false;
  }

  /** Escape cierra el drawer (mismo criterio del dashboard): el listener
   * vive en window porque el foco puede estar en cualquier campo. El
   * selector de países del widget de teléfono también consume Escape
   * mientras está desplegado: en ese caso el evento es suyo y el panel no
   * se cierra. */
  function alTeclear(e: KeyboardEvent) {
    if (e.key !== "Escape" || !abierto) return;
    if (document.querySelector('.iti__selected-country[aria-expanded="true"]')) return;
    cerrar();
  }
  let reservas = $state<Reserva[]>([]);
  let cal = $state<Calendar>();
  let pollTimer: ReturnType<typeof setInterval> | undefined;

  /** Suma de Personas por día (igual que el dashboard): alimenta los
   * cupos junto al número de fecha en cada vista del calendario. */
  const totales = $derived(totalPersonasPorDia(reservas));

  function fechaISO(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function horaISO(d: Date): string {
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }

  /** La API del dashboard devuelve "HH:MM:SS"; el iframe, "HH:MM". */
  function hhmm(h: string): string {
    return h.slice(0, 5);
  }

  /** L61: matchea por dígitos el contacto de Chatwoot (mismo criterio del
   * backend _por_telefono) para marcar sus reservas en el calendario.
   * Sin teléfono conocido (Instagram chats) nada se marca como propio:
   * "" === "" marcaría todas las reservas. */
  function esDelContacto(r: Reserva): boolean {
    if (!telefono) return false;
    return r.telefono.replace(/\D/g, "") === telefono.replace(/\D/g, "");
  }

  async function cargar() {
    if (!key) return;
    try {
      // L61: el calendario muestra TODAS las reservas (disponibilidad del
      // bar); las del contacto se marcan visualmente (losco-propia). Contactos
      // de Instagram pueden llegar sin teléfono: tel va sólo si lo hay.
      const telParam = telefono
        ? `&tel=${encodeURIComponent(telefono)}`
        : "";
      const res = await fetch(
        `/iframe/reservas.json?key=${encodeURIComponent(key)}${telParam}&todas=1`,
      );
      if (res.ok) {
        reservas = await res.json();
      } else {
        avisar(`error ${res.status} al cargar las reservas`, "err");
      }
    } catch {
      estadoFuente = "sin conexión con la API";
    }
  }

  async function reprogramar(id: number, fecha: string, hora: string) {
    const res = await fetch(
      `/iframe/reservas/${id}.json?key=${encodeURIComponent(key)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fecha, hora }),
      },
    );
    if (res.ok) {
      await cargar();
      // Si la reserva editada está abierta en el panel, refrescala con lo nuevo.
      if (seleccionada?.id === id) {
        const fresca = reservas.find((r) => r.id === id);
        if (fresca) {
          seleccionada = fresca;
          cargarDraft(fresca);
        }
      }
    } else {
      avisar(`no se pudo mover la reserva #${id} (${res.status})`, "err");
      await cargar(); // vuelve el evento a su lugar
    }
  }

  /** T4: al cambiar el sector, una ubicación que ya no pertenece al
   * nuevo sector se limpia ("Sin asignar"). */
  function elegirSector(slug: string) {
    draft.sector = slug;
    const vigente = ubicacionesDeSector(slug).some((u) => u.slug === draft.ubicacion);
    if (draft.ubicacion && !vigente) draft.ubicacion = "";
  }

  /** POST (modo crear) o PATCH (modo editar) del borrador — endpoints T9/T10. */
  async function guardar() {
    if (guardando || !modo) return;
    guardando = true;
    try {
      const cuerpo = JSON.stringify({
        nombre: draft.nombre,
        // POST exige telefono (ReservaCreate); PATCH lo acepta para
        // corregirlo. S11: es el del contacto o el que el agente anotó;
        // contacto_chatwoot_id pide al backend escribir el número en el
        // contacto de Chatwoot sólo si está vacío (fail-soft,
        // app/contactos.py). JSON.stringify descarta claves undefined.
        telefono,
        contacto_chatwoot_id: contactoId ?? undefined,
        fecha: draft.fecha,
        hora: draft.hora,
        personas: draft.personas,
        estado: draft.estado,
        // T4: "Sin asignar" viaja como `null` (nunca "") para que el
        // backend guarde NULL y no un slug vacío. La regla del par la
        // valida el backend con app/sectores.py (misma que el CRUD).
        sector: draft.sector || null,
        ubicacion: draft.ubicacion || null,
        // T9 (S9): input numérico vacío → `null` (nunca ""), para que el
        // backend guarde NULL y no 0 ni string.
        sena_abonada:
          typeof draft.sena_abonada === "number" && Number.isFinite(draft.sena_abonada)
            ? draft.sena_abonada
            : null,
        total_acordado:
          typeof draft.total_acordado === "number" && Number.isFinite(draft.total_acordado)
            ? draft.total_acordado
            : null,
        // T9 (S10): motivo vacío → `null`.
        motivo: draft.motivo || null,
        detalles: draft.detalles || null,
        enviar_recordatorio: draft.enviar_recordatorio,
      });
      const url =
        modo === "crear"
          ? `/iframe/reservas.json?key=${encodeURIComponent(key)}`
          : `/iframe/reservas/${seleccionada?.id}.json?key=${encodeURIComponent(key)}`;
      const res = await fetch(url, {
        method: modo === "crear" ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: cuerpo,
      });
      if (res.ok) {
        avisar(modo === "crear" ? "reserva creada" : "reserva guardada");
        cerrar();
        await cargar();
      } else {
        const data = await res.json().catch(() => null);
        const msjs = (data?.detail ?? [])
          .map((e: { loc?: (string | number)[]; msg?: string }) => {
            // "body.telefono" + "Field required" → "telefono: Field required"
            const campo = e.loc?.filter((p) => p !== "body").join(".") ?? "";
            return campo ? `${campo}: ${e.msg ?? ""}` : (e.msg ?? "");
          })
          .filter(Boolean);
        avisar(
          msjs.length ? msjs.join(" · ") : `error al guardar (${res.status})`,
          "err",
        );
      }
    } catch {
      avisar("sin conexión con la API", "err");
    } finally {
      guardando = false;
    }
  }

  /** DELETE en dos clicks dentro del panel (endpoint T10). */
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
      const res = await fetch(
        `/iframe/reservas/${id}.json?key=${encodeURIComponent(key)}`,
        { method: "DELETE" },
      );
      if (res.status === 204) {
        avisar(`reserva #${id} eliminada`);
        cerrar();
        await cargar();
      } else {
        avisar(`no se pudo eliminar la reserva #${id} (${res.status})`, "err");
      }
    } catch {
      avisar("sin conexión con la API", "err");
    } finally {
      guardando = false;
    }
  }

  /** appContext: Chatwoot avisa el contacto de la conversación abierta. */ function onMessage(
    ev: MessageEvent,
  ) {
    let data: any;
    try {
      data = typeof ev.data === "string" ? JSON.parse(ev.data) : ev.data;
    } catch {
      return; // mensaje que no es para nosotros
    }
    if (!data || data.event !== "appContext" || !data.data) return;
    const contact = data.data.contact ?? {};
    contactoId = typeof contact.id === "number" ? contact.id : null;
    contactoNombre = contact.name || "";
    // S11: a contact without a phone (Instagram chats) blocks nothing;
    // the calendar loads all reservations regardless and the agent
    // annotates the number in the create form.
    telefono = contact.phone_number || contact.phone || "";
    cargar();
  }

  /** L66: render custom del evento — personas con 👤 adelante del nombre
   * y la descripción visible en preview (2ª línea truncada), sin entrar al
   * evento. HTML escapado a mano: nombre/detalles son texto de clientes. */
  function esc(s: string): string {
    return s.replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c]!,
    );
  }

  function eventContent(info: any) {
    const r = (info.event.extendedProps as { reserva: Reserva }).reserva;
    const mes = info.view.type === "dayGridMonth";
    const cabecera = mes
      ? `${r.personas} 👤 ${esc(r.nombre)}`
      : `${hhmm(r.hora)} · ${r.personas} 👤 ${esc(r.nombre)}`;
    const detalle = r.detalles
      ? `<div class="truncate text-[10px] font-normal opacity-80">${esc(r.detalles)}</div>`
      : "";
    return {
      html: `<div class="overflow-hidden px-1 leading-tight"><div class="truncate text-[11px] font-semibold">${cabecera}</div>${detalle}</div>`,
    };
  }

  const options = $derived.by<CalendarOptions>(() => ({
    plugins: [
      timeGridPlugin,
      dayGridPlugin,
      interactionPlugin,
      formaThemePlugin,
    ],
    locales: [esLocale],
    locale: "es",
    // L70: el bar quiere el iframe abriendo en MES (el autoDecide de
    // FullCalendar elegía semana según la altura del iframe).
    initialView: "dayGridMonth",
    headerToolbar: {
      left: "prev,next today",
      center: "title",
      right: "timeGridWeek,timeGridDay,dayGridMonth",
    },
    buttonText: { today: "Hoy", week: "Semana", day: "Día", month: "Mes" },
    // Sidebar de Chatwoot: angosta. Sin slot de all-day, media hora por fila,
    // altura fija con scroll interno, abre a la tarde (hora pico del bar).
    allDaySlot: false,
    slotDuration: "00:30:00",
    slotLabelInterval: "01:00",
    // L65: sin header ni padding — el calendario aprovecha todo el alto
    // del iframe de Chatwoot (el shell fija html/body/#app a 100%).
    height: "100%",
    scrollTime: "17:00",
    expandRows: true,

    editable: true,
    eventResizableFromStart: false,
    selectable: true,
    nowIndicator: true,
    navLinks: true,
    dayMaxEvents: true,

    events: $state.snapshot(events) as any,

    // Suma de Personas junto al número del día (misma regla de Valen que
    // el dashboard, 80 aviso / 100 máximo). Ojo: v7 RENOMBRÓ el hook —
    // dayCellContent ya no existe; el número de fecha se customiza con
    // dayCellTopContent, que REEMPLAZA al número, así que lo incluimos
    // junto al total (Mes).
    dayCellTopContent(arg) {
      const total = totales.get(fechaISO(arg.date));
      const esHoy = fechaISO(arg.date) === fechaISO(new Date());
      if (!total && !esHoy) return true; // número default del tema, sin resalto
      // Día de HOY: el tema pinta el resaltado con un nombre de clase
      // interno que cambia en cada build — en vez de adivinar clases,
      // envolvemos el número en un <span> propio con el flag losco-hoy.
      if (!total) {
        return { html: `<span class="losco-hoy">${arg.dayNumberText}</span>` };
      }
      const est = estadoOcupacion(total);
      const num = esHoy
        ? `<span class="losco-hoy">${arg.dayNumberText}</span>`
        : arg.dayNumberText;
      return {
        html: `<span class="inline-flex items-center gap-1">${num}<span class="losco-cupo losco-cupo--${est}">${total} 👤</span></span>`,
      };
    },

    // La clase sobre el elemento del número: resetea el estilo especial
    // que el tema forma le pone al número de HOY (si no, la info de
    // personas se superponía al número — ver .losco-num-fecha en app.css).
    // NO marcar "hoy" acá: este hook no recibe arg.date (verificado en el
    // DOM: la clase --hoy nunca materializaba). El chip azul del día sale
    // del HTML de dayCellTopContent.
    dayCellTopInnerClass() {
      return "losco-num-fecha";
    },

    // Semana/Día (timeGrid): el número de fecha vive en la cabecera de la
    // columna, así que la suma va ahí. En Mes los headers son los nombres
    // de día de la semana (sin fecha): sin suma.
    dayHeaderContent(arg) {
      if (!arg.view.type.startsWith("timeGrid")) return true;
      const total = totales.get(fechaISO(arg.date));
      if (!total) return true;
      const est = estadoOcupacion(total);
      return {
        html: `<span class="inline-flex items-center gap-1">${arg.text}<span class="losco-cupo losco-cupo--${est}">${total} 👤</span></span>`,
      };
    },

    eventContent,
    dateClick(info) {
      abrirCrear(fechaISO(info.date), horaISO(info.date));
    },
    select(info) {
      abrirCrear(fechaISO(info.start), horaISO(info.start));
    },
    eventClick(info) {
      abrir((info.event.extendedProps as { reserva: Reserva }).reserva);
    },
    eventDrop(info) {
      const r = (info.event.extendedProps as { reserva: Reserva }).reserva;
      const d = info.event.start!;
      reprogramar(r.id, fechaISO(d), horaISO(d));
    },
  }));

  const events = $derived.by(() => {
    void listaEstados; // T5: recomputa los colores cuando llegan los estados
    return reservas.map((r) => {
      const c = coloresEstado(r.estado);
      // L64: los eventos de OTROS contactos llevan el color mezclado hacia
      // gris (inline, no depende de clases); los del contacto llevan el
      // color pleno + ring azul. El borde de 2px lo fija una clase utility
      // porque FC pinta border-color por estilo inline.
      const propia = esDelContacto(r);
      return {
        id: String(r.id),
        title: `${r.nombre} · ${r.personas}p`,
        start: `${r.fecha}T${hhmm(r.hora)}:00`,
        color: propia ? c.bg : atenuarColor(c.bg),
        backgroundColor: propia ? c.bg : atenuarColor(c.bg),
        borderColor: propia ? c.border : atenuarColor(c.border, 0.4),
        classNames: propia ? ["ring-2 ring-brand shadow-md"] : [],
        extendedProps: { reserva: r },
      };
    });
  });

  // Sincroniza eventos sin recrear el calendario.
  $effect(() => {
    if (cal) cal.setOption("events", $state.snapshot(events) as any);
  });

  onMount(async () => {
    key = new URLSearchParams(location.search).get("key") ?? "";
    window.addEventListener("message", onMessage);
    // T5: la lista configurable alimenta el select del panel y los
    // colores; el fallback base cubre el fallo del fetch.
    if (
      await cargarEstados(`/iframe/estados.json?key=${encodeURIComponent(key)}`)
    ) {
      listaEstados = nombresDeEstados();
    }
    // T4: la lista de sectores alimenta los selects Sector → Ubicación;
    // si falla el fetch, quedan sólo con "Sin asignar".
    if (
      await cargarSectores(`/iframe/sectores.json?key=${encodeURIComponent(key)}`)
    ) {
      sectores = sectoresConfigurados();
    }
    pollTimer = setInterval(cargar, POLL_MS);
    // Escape cierra el drawer: el foco puede estar en cualquier campo.
    window.addEventListener("keydown", alTeclear);
  });

  onDestroy(() => {
    window.removeEventListener("message", onMessage);
    clearInterval(pollTimer);
    clearTimeout(toastTimer);
    clearTimeout(confirmarTimer);
    window.removeEventListener("keydown", alTeclear);
  });
</script>

<div
  class="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2 border-b border-line-weak"
>
  {#each leyenda as estado}
    <span class="inline-flex items-center gap-1.5 text-xs text-muted">
      <i
        class="w-3 h-3 rounded-sm inline-block"
        style="background: {estiloEstado(estado).bg}"
      ></i>{estiloEstado(estado).label}
    </span>
  {/each}
  <!-- L70: botón visible para crear (hoy sólo se podía por click en un
  hueco del calendario). Reusa abrirCrear con hoy/ahora ocupados. -->
  <button
    type="button"
    class="ml-auto text-xs font-medium rounded px-2.5 py-1 bg-brand text-on-brand hover:bg-brand-hover cursor-pointer"
    onclick={() => abrirCrear(fechaISO(new Date()), horaISO(new Date()))}
  >
    + Nueva reserva
  </button>
</div>
<div class="flex h-full flex-col overflow-hidden">
  {#if toast}
    <div
      class="px-3 py-1.5 text-xs {toast.tipo === 'ok'
        ? 'text-ok-text bg-ok-surface'
        : 'text-danger-text bg-danger-surface'}"
      role="status"
      transition:fade
    >
      {toast.texto}
    </div>
  {/if}

  <div class="min-h-0 flex-1">
    <FullCalendarHost {options} bind:cal />
  </div>
</div>

<!-- T5 (S5): gestión de reserva como drawer superpuesto, mismo patrón del
dashboard (App.svelte). El calendario conserva el ancho completo y el panel
entra desde la derecha sobre un fondo oscurecido. Montado siempre: cerrado
queda `inert` (sin foco ni clicks) y fuera del árbol de accesibilidad,
corrido con transform. Cierre por Escape (window keydown), click en el
fondo y el botón Cerrar. -->
<div
  data-testid="drawer-backdrop"
  aria-hidden="true"
  class="fixed inset-0 z-40 bg-black/50 transition-opacity duration-200 {abierto ? 'opacity-100' : 'pointer-events-none opacity-0'}"
  onclick={cerrar}
></div>

<div
  role="dialog"
  aria-modal="true"
  aria-label="Gestión de reserva"
  aria-hidden={!abierto}
  inert={!abierto}
  class="fixed top-0 right-0 z-50 flex h-full w-full max-w-[430px] flex-col border-l border-line bg-surface shadow-2xl transition-transform duration-200 ease-out {abierto ? 'translate-x-0' : 'translate-x-full'}"
>
  <div class="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
    <div class="min-w-0">
      <span class="block text-xs font-semibold uppercase tracking-wider text-brand-text">
        {#if modo === "crear"}Alta de reserva{:else}Detalle de reserva · {seleccionada?.telefono}{/if}
      </span>
      <h2 class="mt-0.5 truncate text-lg font-semibold text-fg">
        {#if modo === "crear"}Nueva reserva{:else}Reserva Nº {seleccionada?.id}{/if}
      </h2>
    </div>
    <button
      type="button"
      class="shrink-0 rounded border border-line-strong px-2.5 py-1 text-xs font-medium text-muted hover:bg-surface-hover"
      onclick={cerrar}
    >Cerrar</button>
  </div>

  <form
    class="flex min-h-0 flex-1 flex-col"
    onsubmit={(e) => {
      e.preventDefault();
      guardar();
    }}
  >
    <div class="flex-1 overflow-y-auto px-5 py-4">
      <div class="grid grid-cols-2 gap-2 text-xs">
        <label class="col-span-2 flex flex-col gap-0.5">
          <span class="text-muted">Nombre</span>
          <input
            class="rounded border border-line-strong bg-surface text-fg px-2 py-1"
            type="text"
            bind:value={draft.nombre}
            required
          />
        </label>
        <!-- for= al input tel: ver nota en App.svelte — un <label> que
        envuelve al widget reenvía el click al botón de la banderita. -->
        <label class="col-span-2 flex flex-col gap-0.5" for="tel-iframe">
          <span class="text-muted">Teléfono</span>
          <InputTelefono bind:value={telefono} inputId="tel-iframe" />
          {#if !telefono}
            <span class="text-muted">
              El contacto no tiene teléfono en Chatwoot — elegí el país y anotá
              el número (ej: 9 321 098 7654); queda registrado también en su
              contacto.
            </span>
          {/if}
        </label>
        <label class="flex flex-col gap-0.5">
          <span class="text-muted">Fecha</span>
          <input
            class="rounded border border-line-strong bg-surface text-fg px-2 py-1"
            type="date"
            bind:value={draft.fecha}
            required
          />
        </label>
        <label class="flex flex-col gap-0.5">
          <span class="text-muted">Hora</span>
          <input
            class="rounded border border-line-strong bg-surface text-fg px-2 py-1"
            type="time"
            bind:value={draft.hora}
            required
          />
        </label>
        <label class="flex flex-col gap-0.5">
          <span class="text-muted">Personas</span>
          <input
            class="rounded border border-line-strong bg-surface text-fg px-2 py-1"
            type="number"
            min="1"
            max="200"
            bind:value={draft.personas}
            required
          />
        </label>
        <div class="flex flex-col gap-0.5">
          <span class="text-muted">Estado</span>
          <!-- Mismo listbox con bullets que el drawer del dashboard. -->
          <SelectEstado
            id="estado-iframe"
            label="Estado"
            value={draft.estado}
            estados={listaEstados}
            onchange={(slug) => (draft.estado = slug)}
          />
        </div>
        <!-- T4 (sector-ubicacion): Sector → Ubicación, ambos selects, misma
        semántica del dashboard (App.svelte): la ubicación queda
        deshabilitada sin sector y sus opciones son sólo las del sector
        elegido (S3). "Sin asignar" = "" en el draft. -->
        <label class="flex flex-col gap-0.5">
          <span class="text-muted">Sector</span>
          <select
            class="rounded border border-line-strong bg-surface text-fg px-2 py-1"
            value={draft.sector}
            onchange={(e) => elegirSector((e.currentTarget as HTMLSelectElement).value)}
          >
            <option value="">Sin asignar</option>
            {#each sectores as s}
              <option value={s.slug}>{s.nombre}</option>
            {/each}
          </select>
        </label>
        <label class="flex flex-col gap-0.5">
          <span class="text-muted">Ubicación</span>
          <select
            class="rounded border border-line-strong bg-surface text-fg px-2 py-1 disabled:opacity-50"
            bind:value={draft.ubicacion}
            disabled={!draft.sector}
          >
            <option value="">Sin asignar</option>
            {#each ubicacionesDeSector(draft.sector) as u}
              <option value={u.slug}>{u.nombre}</option>
            {/each}
          </select>
        </label>
        <!-- T9 (S9/S10): Seña y Motivo, el par previo a Detalles —
        conserva el ritmo de pares del grid. Seña: pesos enteros
        (min 0, step 100), vacío = sin seña (NULL en el backend).
        Motivo: etiqueta rápida libre, máx 60. Mismos criterios del
        drawer (App.svelte). -->
        <label class="flex flex-col gap-0.5">
          <span class="text-muted">Seña abonada ($)</span>
          <InputDinero bind:value={draft.sena_abonada} />
        </label>
        <label class="flex flex-col gap-0.5">
          <span class="text-muted">Total Acordado ($)</span>
          <InputDinero bind:value={draft.total_acordado} />
        </label>
        <label class="flex flex-col gap-0.5">
          <span class="text-muted">Motivo</span>
          <input
            class="rounded border border-line-strong bg-surface text-fg px-2 py-1"
            type="text"
            maxlength="60"
            bind:value={draft.motivo}
            placeholder="Ej. Cumple, Despedida, Cena…"
          />
        </label>
        <label class="col-span-2 flex flex-col gap-0.5">
          <span class="text-muted">Detalles / Notas Operativas</span>
          <!-- Descripción libre: textarea con alto automático (envuelve el
          texto y crece con el contenido). maxlength = límite del backend.
          El valor viaja como PARÁMETRO de la acción (use:autoGrow={…}): el
          drawer está siempre montado y sin update() el alto no se
          recalcula al abrir una reserva — la nota queda en una línea. -->
          <textarea
            class="rounded border border-line-strong bg-surface text-fg px-2 py-1 resize-none"
            rows="3"
            maxlength="2000"
            bind:value={draft.detalles}
            use:autoGrow={draft.detalles}
            placeholder="ej. cumpleaños, mesa cerca de la ventana…"
          ></textarea>
        </label>
        <label class="col-span-2 flex items-center gap-2">
          <input type="checkbox" bind:checked={draft.enviar_recordatorio} />
          <span class="text-muted">Enviar recordatorio por WhatsApp</span>
        </label>
      </div>
    </div>

    <!-- Acciones fijas al pie: el formulario scrollea arriba, los botones
    no se van con el scroll. -->
    <div class="shrink-0 border-t border-line px-5 py-4">
      <div class="flex gap-2">
        <button
          type="submit"
          class="flex-1 rounded bg-brand px-2 py-1.5 font-medium text-on-brand hover:bg-brand-hover disabled:opacity-50"
          disabled={guardando}
          >{guardando
            ? "Guardando…"
            : modo === "crear"
              ? "Crear reserva"
              : "Guardar"}</button
        >
        {#if modo === "editar"}
          <button
            type="button"
            class="rounded border px-2 py-1.5 font-medium disabled:opacity-50 {confirmandoEliminar
              ? 'border-danger bg-danger text-on-brand'
              : 'border-danger-soft bg-danger-surface text-danger-text hover:bg-danger-soft'}"
            onclick={eliminar}
            disabled={guardando}
            >{confirmandoEliminar
              ? "¿Seguro? Click de nuevo"
              : "Eliminar"}</button
          >
        {/if}
      </div>
    </div>
  </form>
</div>
