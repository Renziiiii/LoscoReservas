<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import {
    cargarEstados,
    cargarSectores,
    esSesionVencida,
    ESTADOS,
    irAlLogin,
    nombresDeEstados,
    sectoresConfigurados,
    ubicacionesDeSector,
    type Estado,
    type Reserva,
    type SectorConfig,
  } from "./lib/reservas";
  import CalendarioReservas from "./lib/CalendarioReservas.svelte";
  import SelectEstado from "./lib/SelectEstado.svelte";
  import ResumenDiario from "./lib/ResumenDiario.svelte";
  import { autoGrow } from "./lib/autoGrow";
  import InputTelefono from "./lib/InputTelefono.svelte";
  import InputDinero from "./lib/InputDinero.svelte";
  import TareasPanel from "./lib/loscotask/TareasPanel.svelte";
  // Look vanilla de FullCalendar (como los demos): theme forma + paleta blue.
  // Estos imports van DESPUÉS de app.css (ver app.css: cascade a propósito).
  import "fullcalendar/skeleton.css";
  import "fullcalendar/themes/forma/theme.css";
  import "fullcalendar/themes/forma/palettes/blue.css";

  let reservas = $state<Reserva[]>([]);
  /** Estados configurados: alimentan los chips del Resumen Diario, los
   * colores del calendario y el select de estado del drawer. El fallback
   * base cubre hasta que cargue la lista del backend (T5). */
  let leyenda = $state<Estado[]>(ESTADOS);
  /** T3: sectores configurables (con sus ubicaciones) para los selects
   * del drawer; queda vacío si el backend no carga la lista. */
  let sectores = $state<SectorConfig[]>([]);
  let seleccionada = $state<Reserva | null>(null);
  /** "editar" con la reserva clickeada, "crear" con fecha/hora precargadas. */
  let modo = $state<"editar" | "crear" | null>(null);
  /** El drawer de gestión queda montado SIEMPRE y se corre con `transform`:
   * la entrada y la salida son CSS puro (la animación del boceto), sin
   * depender de transiciones de bloque de Svelte. `abierto` es lo único
   * que decide si se ve; cerrado también queda `inert` (sin foco ni
   * clicks) y fuera del árbol de accesibilidad. */
  let abierto = $state(false);
  /** Borrador editable del drawer: sólo viaja al backend al guardar (S10).
   * Nunca es null justamente porque el formulario no se desmonta. */
  let draft = $state({
    nombre: "",
    telefono: "",
    fecha: "",
    hora: "",
    personas: 2,
    estado: "pendiente" as Estado,
    /** T3: slugs de sector/ubicación, "" = sin asignar (al backend viaja
     * `null`, nunca "", para que guarde NULL — ver guardar()). */
    sector: "",
    ubicacion: "",
    /** T8 (S9/S10): seña en pesos enteros (null = sin seña) y motivo
     * como etiqueta rápida; vacíos viajan `null` al backend — ver
     * guardar() y cargarDraft(). */
    sena_abonada: null as number | null,
    /** Total acordado en pesos (null = sin total), junto a la seña. */
    total_acordado: null as number | null,
    motivo: "",
    detalles: "",
    enviar_recordatorio: true,
  });
  let guardando = $state(false);
  /** Baja en dos clicks, sin window.confirm (mismo criterio del iframe). */
  let confirmandoEliminar = $state(false);

  // --- resumen-diario (T3/T4): vistas del header + ajustes ---

  /** Vista activa según el selector del header. `Resumen Diario` abre
   * por defecto (S3); las otras cinco son vistas de FullCalendar. */
  type Vista = "resumen" | "multiMonthYear" | "dayGridMonth" | "timeGridWeek" | "timeGridDay" | "listWeek";
  const VISTAS: { id: Vista; label: string }[] = [
    { id: "resumen", label: "Resumen Diario" },
    { id: "multiMonthYear", label: "Año" },
    { id: "dayGridMonth", label: "Mes" },
    { id: "timeGridWeek", label: "Semana" },
    { id: "timeGridDay", label: "Día" },
    { id: "listWeek", label: "Agenda" },
  ];
  let vista = $state<Vista>("resumen");

  // --- loscotask (T1): barra de apps — Reservas y Tareas (L3: sin
  // prefijo «Losco»; la marca vive sola arriba del sidebar) ---

  /** App activa según el sidebar izquierdo. `reservas` abre por
   * defecto (S1); `tareas` muestra su estado vacío hasta que llegue
   * la implementación del PRD (S2). */
  type App = "reservas" | "tareas";
  const APPS: { id: App; label: string }[] = [
    { id: "reservas", label: "Reservas" },
    { id: "tareas", label: "Tareas" },
  ];
  let app = $state<App>("reservas");
  /** S26: «Editar listado» vive en el submenú del sidebar y controla el
   * modo edición inline del panel de Tareas (estado levantado). */
  let editandoTareas = $state(false);
  let submenuTareas = $state(false);

  // --- loscotask T2 (S7/S9): sidebar colapsable, con estado persistente ---

  /** `true` = barrita de iconos (w-14), como el sidebar de Chatwoot. Se
   * guarda en localStorage (S9): al recargar queda como lo dejó el usuario. */
  let sidebarCollapsed = $state(false);
  /** T5.3 (S15): ancho arrastrable como Chatwoot — se arrastra el borde y,
   * debajo del umbral, colapsa solo a la barrita de iconos. */
  const SIDEBAR_MAX = 320;
  const UMBRAL_COLAPSO = 80;
  const SIDEBAR_RAIL = 56;
  let sidebarAncho = $state(224);
  let arrastrando = $state(false);
  try {
    sidebarCollapsed = localStorage.getItem("losco.sidebar") === "1";
    const anchoGuardado = Number(localStorage.getItem("losco.sidebar.width"));
    if (Number.isFinite(anchoGuardado) && anchoGuardado >= UMBRAL_COLAPSO && anchoGuardado <= SIDEBAR_MAX) {
      sidebarAncho = anchoGuardado;
    }
    const appGuardada = localStorage.getItem("losco.app");
    if (appGuardada === "reservas" || appGuardada === "tareas") app = appGuardada;
  } catch {
    // localStorage puede no estar disponible (modo privado): queda abierta.
  }
  function persistirSidebar() {
    try {
      localStorage.setItem("losco.sidebar", sidebarCollapsed ? "1" : "0");
      if (!sidebarCollapsed) localStorage.setItem("losco.sidebar.width", String(sidebarAncho));
    } catch {
      // sin persistencia disponible: el toggle funciona igual
    }
  }
  function iniciarArrastre(e: PointerEvent) {
    e.preventDefault();
    arrastrando = true;
    const inicioX = e.clientX;
    const anchoInicio = sidebarCollapsed ? SIDEBAR_RAIL : sidebarAncho;
    const mover = (ev: PointerEvent) => {
      const nuevo = anchoInicio + (ev.clientX - inicioX);
      if (nuevo < UMBRAL_COLAPSO) {
        sidebarCollapsed = true;
      } else {
        sidebarCollapsed = false;
        sidebarAncho = Math.min(nuevo, SIDEBAR_MAX);
      }
    };
    const soltar = () => {
      window.removeEventListener("pointermove", mover);
      window.removeEventListener("pointerup", soltar);
      arrastrando = false;
      persistirSidebar();
    };
    window.addEventListener("pointermove", mover);
    window.addEventListener("pointerup", soltar);
  }
  /** L12: volver a Tareas desde el sidebar SIEMPRE muestra el dashboard
   * normal: si había modo edición (configuración) activo, sale de él. */
  function irATareasDashboard() {
    editandoTareas = false;
    recordarApp("tareas");
  }
  /** "Estás en la pantalla de edición": marca el submenú y decide qué
   * hace el clic (marcado = salir; sin marcar = entrar y navegar). */
  let enEdicionTareas = $derived(app === "tareas" && editandoTareas);

  // --- L15: el modo de la planilla de Tareas vive en el header ---

  type ModoTareas = "dia" | "semana" | "mes";
  let modoTareas = $state<ModoTareas>("semana");
  // Carga por usuario (S9): al iniciar sesión se restaura su vista.
  $effect(() => {
    const suf = usuario ?? "anon";
    let v: unknown = null;
    try {
      const raw = localStorage.getItem(`losco.tareas.modo.${suf}`);
      v = raw ? JSON.parse(raw) : null;
    } catch {
      v = null;
    }
    modoTareas = v === "dia" ? "dia" : "semana";
  });
  function elegirModoTareas(nuevo: ModoTareas) {
    if (nuevo === "mes") return;
    modoTareas = nuevo;
    try {
      localStorage.setItem(`losco.tareas.modo.${usuario ?? "anon"}`, JSON.stringify(nuevo));
    } catch {
      // sin persistencia disponible: el modo cambia igual
    }
  }
  function recordarApp(nueva: App) {
    app = nueva;
    try {
      localStorage.setItem("losco.app", nueva);
    } catch {
      // sin persistencia disponible
    }
  }

  // --- loscotask T2 (S10): usuario de la sesión, para la sección de abajo ---

  /** Username del JWT (cookie `losco_session`); null = sin sesión. */
  let usuario = $state<string | null>(null);
  /** T5 (S13): /api/auth/me también informa si el usuario es admin. */
  let esAdmin = $state(false);
  onMount(async () => {
    try {
      const r = await fetch("/api/auth/me");
      if (esSesionVencida(r)) {
        irAlLogin();
        return;
      }
      if (r.ok) {
        const me = (await r.json()) as { username?: string; is_admin?: boolean };
        usuario = me.username ?? null;
        esAdmin = me.is_admin === true;
      }
    } catch {
      // sin backend: la sección muestra el fallback
    }
  });
  /** Aforo configurable (S6): alimenta `N%` y `de M cap.` del panel.
   * 120 = fallback, igual que el seed del backend, si el fetch falla. */
  let aforo = $state(120);
  /** Estado que asigna "Marcar llegada" (S5); null = sin acción. */
  let estadoLlegada = $state<string | null>(null);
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
      if (esSesionVencida(res)) {
        irAlLogin();
        return;
      }
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          reservas = data;
          usandoAPI = true;
          // Si la reserva editada está abierta en el panel, refrescala.
          if (seleccionada && modo === "editar") {
            const fresca = data.find((r: Reserva) => r.id === seleccionada!.id);
            if (fresca) seleccionada = fresca;
          }
        }
      }
    } catch {
      // Sin conexión: se conserva lo último cargado (el polling reintenta).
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
      // El backend guarda NULL cuando no hay: en el draft, "" = sin asignar.
      sector: r.sector ?? "",
      ubicacion: r.ubicacion ?? "",
      // T8: NULL del backend = vacío en el draft.
      sena_abonada: r.sena_abonada ?? null,
      total_acordado: r.total_acordado ?? null,
      motivo: r.motivo ?? "",
      detalles: r.detalles ?? "",
      enviar_recordatorio: r.enviar_recordatorio ?? true,
    };
  }

  function abrir(r: Reserva) {
    seleccionada = r;
    modo = "editar";
    cargarDraft(r);
    abierto = true;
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
      sector: "",
      ubicacion: "",
      sena_abonada: null,
      total_acordado: null,
      motivo: "",
      detalles: "",
      enviar_recordatorio: true,
    };
    abierto = true;
    confirmandoEliminar = false;
  }

  function cerrar() {
    seleccionada = null;
    modo = null;
    abierto = false;
    confirmandoEliminar = false;
  }

  /** Escape cierra el drawer. El selector de países del widget de teléfono
   * (intl-tel-input) también consume Escape mientras está desplegado: en
   * ese caso el evento es suyo y el panel no se cierra. */
  function alTeclear(e: KeyboardEvent) {
    if (e.key !== "Escape" || !abierto) return;
    if (document.querySelector('.iti__selected-country[aria-expanded="true"]')) return;
    cerrar();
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

  /** T3: al cambiar el sector, una ubicación que ya no pertenece al
   * nuevo sector se limpia ("Sin asignar"). */
  function elegirSector(slug: string) {
    draft.sector = slug;
    const vigente = ubicacionesDeSector(slug).some((u) => u.slug === draft.ubicacion);
    if (draft.ubicacion && !vigente) draft.ubicacion = "";
  }

  /** T3 (resumen-diario S3/S4): cambio de vista desde el selector del
   * header. Volver al Resumen Diario limpia el rango del calendario
   * para que el próximo fetch (y el polling) traiga TODAS las reservas
   * — el panel necesita el día completo aunque el calendario esté
   * desmontado o su rango visible esté lejos. */
  function cambiarVista(nueva: Vista) {
    if (nueva === vista) return;
    vista = nueva;
    if (nueva === "resumen") {
      rangoActual = null;
      cargarReservas();
    }
  }

  /** PUT (crear) o PATCH (editar) del borrador — S10, misma UX del iframe
   * pero contra la API autenticada (/api/reservas). */
  async function guardar() {
    if (guardando || !usandoAPI) return;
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
        // "Sin asignar" viaja como `null` (nunca "") para que el backend
        // guarde NULL y no un slug vacío.
        sector: draft.sector || null,
        ubicacion: draft.ubicacion || null,
        // T8 (S9): input numérico vacío → `null` (nunca ""), para que el
        // backend guarde NULL y no 0 ni string.
        sena_abonada:
          typeof draft.sena_abonada === "number" && Number.isFinite(draft.sena_abonada)
            ? draft.sena_abonada
            : null,
        total_acordado:
          typeof draft.total_acordado === "number" && Number.isFinite(draft.total_acordado)
            ? draft.total_acordado
            : null,
        // T8 (S10): motivo vacío → `null`.
        motivo: draft.motivo || null,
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
      } else if (esSesionVencida(res)) {
        irAlLogin();
        return;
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
      if (esSesionVencida(res)) {
        irAlLogin();
        return;
      }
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
      if (esSesionVencida(res)) {
        irAlLogin();
        return;
      }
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
      } else if (esSesionVencida(res)) {
        irAlLogin();
        return;
      } else {
        avisar(`no se pudo mover la reserva #${id} (${res.status})`, "err");
        await cargarReservas();
      }
    } catch {
      avisar("sin conexión con la API", "err");
      await cargarReservas();
    }
  }

  /** S5: "Marcar llegada" — asigna el estado configurado en Ajustes
   * (`estado_llegada`) al PATCH y reemplaza la reserva localmente, con
   * el mismo aviso efímero de la edición. */
  async function marcarLlegada(r: Reserva) {
    if (!usandoAPI || !estadoLlegada) return;
    try {
      const res = await fetch(`/api/reservas/${r.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ estado: estadoLlegada }),
      });
      if (res.ok) {
        avisar(`llegada marcada · ${r.nombre}`);
        reemplazarLocal(await res.json());
      } else if (esSesionVencida(res)) {
        irAlLogin();
        return;
      } else {
        avisar(`no se pudo marcar la llegada de ${r.nombre} (${res.status})`, "err");
      }
    } catch {
      avisar("sin conexión con la API", "err");
    }
  }

  function hhmm(h: string): string {
    return h.slice(0, 5);
  }

  onMount(async () => {
    // T5: la lista configurable de estados alimenta la leyenda y los
    // colores; el fallback base cubre el fallo del fetch.
    if (await cargarEstados("/api/estados")) leyenda = nombresDeEstados();
    // T3: la lista de sectores alimenta los selects Sector → Ubicación;
    // si falla el fetch, quedan sólo con "Sin asignar".
    if (await cargarSectores("/api/sectores")) sectores = sectoresConfigurados();
    // resumen-diario (T4): aforo y estado_llegada del GET /api/ajustes.
    // Sin la API, quedan los fallbacks (120 / sin estado).
    try {
      const res = await fetch("/api/ajustes");
      if (esSesionVencida(res)) {
        irAlLogin();
        return;
      }
      if (res.ok) {
        const a = await res.json();
        if (typeof a.aforo === "number" && a.aforo > 0) aforo = a.aforo;
        if (typeof a.estado_llegada === "string" && a.estado_llegada) estadoLlegada = a.estado_llegada;
      }
    } catch {
      // fallback: aforo 120 / estadoLlegada null (S6/S5)
    }
    await cargarReservas();
    // (2) Polling: todos en la oficina ven cambios sin tocar nada.
    pollTimer = setInterval(cargarReservas, POLL_MS);
    // Escape cierra el drawer: el listener vive en window porque el foco
    // puede estar en cualquier campo del formulario.
    window.addEventListener("keydown", alTeclear);
  });

  // Limpieza del polling al desmontar (evita fetches zombis en dev con HMR).
  onDestroy(() => {
    clearInterval(pollTimer);
    clearTimeout(toastTimer);
    clearTimeout(confirmarTimer);
    window.removeEventListener("keydown", alTeclear);
  });
</script>

<!-- L14: layout de alto fijo — barra de apps fija a la izquierda,
header fijo, el resto scrollea por dentro de cada columna; nada se sale
del viewport. Sin padding ni gap: los paneles quedan pegados entre sí y a
los bordes, esquinas rectas. -->
<div class="flex h-screen overflow-hidden">
<!-- loscotask T1 (S1): barra izquierda de apps. La marca «Losco» vive
acá; los botones del sidebar identifican cada app — el header de
reservas no repite el nombre (L2). Filas h-8 con seleccionado
bg-surface-active (el patrón de nav de Chatwoot). -->
<aside
  class="relative flex shrink-0 flex-col border-r border-line bg-surface {arrastrando ? '' : 'transition-[width] duration-200'}"
  style="width: {sidebarCollapsed ? SIDEBAR_RAIL : sidebarAncho}px"
>
  <!-- T2 (S7): fila de marca, estilo Chatwoot. S15.1: sin flechita de
  colapso — la manija de arrastre del borde es el único mecanismo. -->
  <div class="flex items-center border-b border-line {sidebarCollapsed ? 'justify-center py-3.5' : 'gap-2.5 px-4 py-3.5'}">
    {#if !sidebarCollapsed}
      <img class="block h-8 w-8 rounded-md" src="/static/LoscoLogo.jpg" alt="Losco">
      <span class="text-base font-medium text-fg">Losco</span>
    {/if}
  </div>
  <nav class="flex flex-col gap-0.5 p-2" aria-label="Apps">
    {#each APPS as a (a.id)}
      <div class="flex flex-col">
        <div class="flex items-center gap-0.5">
          <button
            type="button"
            title={a.label}
            aria-current={app === a.id ? "page" : undefined}
            class="flex h-8 items-center gap-2 rounded-lg text-sm {sidebarCollapsed ? 'w-8 justify-center px-0' : 'min-w-0 flex-1 px-2'} {app === a.id
              ? 'bg-surface-active font-medium text-fg'
              : 'text-muted hover:bg-surface-hover hover:text-fg'}"
            onclick={() => (a.id === "tareas" ? irATareasDashboard() : recordarApp(a.id))}
          >
            {#if a.id === "reservas"}
              <svg class="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3v2.25M17 3v2.25M3.75 9h16.5M5.25 5.25h13.5a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5H5.25a1.5 1.5 0 0 1-1.5-1.5v-12a1.5 1.5 0 0 1 1.5-1.5Z"/></svg>
            {:else}
              <svg class="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5.25H6.75A1.5 1.5 0 0 0 5.25 6.75v12a1.5 1.5 0 0 0 1.5 1.5h9a1.5 1.5 0 0 0 1.5-1.5v-2.25M12 3.75h6a1.5 1.5 0 0 1 1.5 1.5v6M9.75 10.5l7.5-7.5m0 0v4.5m-4.5-4.5h4.5"/></svg>
            {/if}
            {#if !sidebarCollapsed}<span class="truncate">{a.label}</span>{/if}
          </button>
          {#if a.id === "tareas" && !sidebarCollapsed}
            <button
              type="button"
              data-testid="sidebar-tareas-toggle"
              aria-label={submenuTareas ? "Contraer submenú" : "Expandir submenú"}
              title={submenuTareas ? "Contraer submenú" : "Expandir submenú"}
              aria-expanded={submenuTareas}
              onclick={() => (submenuTareas = !submenuTareas)}
              class="flex h-8 w-6 shrink-0 items-center justify-center rounded-lg p-0 text-muted hover:bg-surface-hover hover:text-fg active:scale-[0.97]"
            >
              <svg
                class="h-3.5 w-3.5 transition-transform duration-150 {submenuTareas ? 'rotate-90' : ''}"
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
        </div>
        {#if a.id === "tareas" && !sidebarCollapsed && submenuTareas}
          <div class="mt-0.5 flex flex-col gap-0.5" data-testid="submenu-tareas">
            <!-- L12: el estado marcado es "estás en la pantalla de
            edición" (enEdicionTareas, derivado en el script), no un
            booleano suelto — así un clic siempre hace lo que la vista
            promete (marcado: salir; sin marcar: entrar). -->
            <button
              type="button"
              data-testid="sidebar-editar-listado"
              aria-pressed={enEdicionTareas}
              disabled={!esAdmin}
              title={esAdmin ? "Editar áreas y tareas" : "Solo administradores"}
              onclick={() => {
                if (!esAdmin) return;
                if (enEdicionTareas) {
                  editandoTareas = false;
                } else {
                  editandoTareas = true;
                  if (app !== "tareas") recordarApp("tareas");
                }
              }}
              class="flex h-8 items-center rounded-lg pl-8 pr-2 text-sm {esAdmin
                ? enEdicionTareas
                  ? 'bg-brand/10 font-medium text-brand-text hover:bg-brand/20'
                  : 'text-muted hover:bg-surface-hover hover:text-fg'
                : 'cursor-not-allowed text-faint opacity-60'}"
            >Editar listado</button>
          </div>
        {/if}
      </div>
    {/each}
  </nav>
  <!-- T5.3 (S16): pie del sidebar con el engranaje a la izquierda de la
  caja de usuario (el botón flotante fijo ya no existe). Colapsado queda
  el engranaje arriba y el avatar debajo, centrados. -->
  <div class="mt-auto flex items-center border-t border-line {sidebarCollapsed ? 'flex-col justify-center gap-1 py-3' : 'gap-2 px-3 py-3'}">
    <a
      href="/settings"
      title="Configuración"
      aria-label="Configuración"
      class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-surface-hover hover:text-fg"
    >
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="h-4 w-4" aria-hidden="true">
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
      </svg>
    </a>
    <div
      data-testid="sidebar-user"
      class="flex min-w-0 items-center gap-2.5"
    >
      <span
        class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-medium text-brand-text"
        aria-hidden="true"
      >{usuario ? usuario.charAt(0) : "?"}</span>
      {#if !sidebarCollapsed}
        <span class="truncate text-sm font-medium text-fg">{usuario ?? "Sin sesión"}</span>
      {/if}
    </div>
  </div>
  <!-- T5.3 (S15): manija de arrastre en el borde derecho, como el
  divisor de Chatwoot. -->
  <div
    role="separator"
    aria-orientation="vertical"
    aria-label="Redimensionar barra lateral"
    data-testid="sidebar-drag"
    class="absolute inset-y-0 right-0 z-10 w-2 cursor-col-resize touch-none {arrastrando ? 'bg-brand/20' : 'hover:bg-brand/10'}"
    onpointerdown={iniciarArrastre}
  ></div>
</aside>

<div class="flex min-w-0 flex-1 flex-col">
<header class="flex flex-wrap items-center gap-3 px-5 py-2.5 border-b border-line">
  {#if app === "reservas"}
  <!-- resumen-diario T3 (S1): selector de vistas al lado de la marca —
  segmented control con pestañas redondeadas, la activa con tinte brand.
  Visto: cada pestaña es un <button role="tab"> con aria-selected. -->
  <nav
    role="tablist"
    aria-label="Vistas"
    class="losco-strip ml-1 flex max-w-full items-center gap-0.5 rounded border border-line bg-surface p-0.5"
  >
    {#each VISTAS as v (v.id)}
      <button
        role="tab"
        type="button"
        aria-selected={vista === v.id}
        class="rounded px-2.5 py-1 text-xs font-medium {vista === v.id
          ? 'bg-brand-soft text-brand-text'
          : 'text-muted hover:bg-surface-hover hover:text-fg'}"
        onclick={() => cambiarVista(v.id)}
      >{v.label}</button>
    {/each}
  </nav>
  {:else if app === "tareas"}
  <!-- L15: el modo de la planilla de Tareas vive en el header, como el
  selector de vistas de Reservas (misma tira losco-strip; Por mes
  deshabilitado hasta su slice). -->
  <div
    class="losco-strip ml-1 inline-flex w-fit items-center gap-0.5 rounded border border-line bg-surface p-0.5"
    role="group"
    aria-label="Modo de período"
  >
    <!-- Estilo idéntico al tablist de Vistas de Reservas: pestañas sin
    borde, activa con bg-brand-soft, misma tipografía y paddings. -->
    <button
      type="button"
      data-testid="modo-dia"
      aria-pressed={modoTareas === "dia"}
      onclick={() => elegirModoTareas("dia")}
      class="rounded px-2.5 py-1 text-xs font-medium {modoTareas === "dia"
        ? 'bg-brand-soft text-brand-text'
        : 'text-muted hover:bg-surface-hover hover:text-fg'}"
    >Por día</button>
    <button
      type="button"
      data-testid="modo-semana"
      aria-pressed={modoTareas === "semana"}
      onclick={() => elegirModoTareas("semana")}
      class="rounded px-2.5 py-1 text-xs font-medium {modoTareas === "semana"
        ? 'bg-brand-soft text-brand-text'
        : 'text-muted hover:bg-surface-hover hover:text-fg'}"
    >Por semana</button>
    <button
      type="button"
      data-testid="modo-mes"
      disabled
      title="Próximamente"
      class="cursor-not-allowed rounded px-2.5 py-1 text-xs font-medium text-faint opacity-60"
    >Por mes</button>
  </div>
  {/if}
</header>

{#if app === "reservas"}
<main class="flex min-h-0 flex-1 flex-col overflow-y-auto lg:overflow-hidden">
  {#if vista === "resumen"}
    <!-- resumen-diario (T4): panel del artboard 01 · Resumen Diario -->
    <div class="flex min-h-0 flex-1 flex-col overflow-y-auto p-5">
      <div class="mx-auto w-full max-w-[1440px]">
        <ResumenDiario
          {reservas}
          estados={leyenda}
          {sectores}
          {aforo}
          estadoLlegada={estadoLlegada}
          onAbrir={(r) => abrir(r)}
          onMarcarLlegada={(r) => marcarLlegada(r)}
        />
      </div>
    </div>
  {:else}
    <!-- Las cinco vistas del calendario: la vista la aplica el propio
    componente (initialView al montar + changeView en cambios, T3). -->
    <div class="flex min-h-0 min-w-0 flex-1 flex-col border border-line bg-surface">
      <CalendarioReservas
      {reservas}
      estados={leyenda}
      vista={vista}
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
  {/if}
</main>
{:else}
  <!-- loscotask T3 (S4-S9): panel de Tareas con planilla por área,
  filtros y persistencia por usuario. -->
  <main class="flex min-h-0 flex-1 flex-col overflow-y-auto">
    <TareasPanel
      usuario={usuario}
      isAdmin={esAdmin}
      editando={editandoTareas}
      onToggleEdicion={() => {
        if (esAdmin) editandoTareas = !editandoTareas;
      }}
      modo={modoTareas}
      onElegirModo={elegirModoTareas}
    />
  </main>
{/if}
</div>
</div>

<!-- Gestión de reserva: drawer superpuesto, no columna del layout. El
calendario conserva el ancho completo y el panel entra desde la derecha
sobre un fondo oscurecido (el patrón del boceto operacional). Montado
siempre: cerrado queda `inert` (sin foco ni clicks), corrido con
transform y fuera del árbol de accesibilidad. -->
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
        {modo === "crear" ? "Alta de reserva" : `Reserva Nº ${seleccionada?.id ?? ""}`}
      </span>
      <h2 class="mt-0.5 truncate text-lg font-semibold text-fg">
        {modo === "crear" ? "Nueva reserva" : draft.nombre || "Detalle de reserva"}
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
    onsubmit={(e) => { e.preventDefault(); guardar(); }}
  >
    <div class="flex-1 overflow-y-auto px-5 py-4">
      <div class="grid grid-cols-2 gap-3 text-sm">
        <label class="col-span-2 flex flex-col gap-1">
          <span class="flex items-center gap-1 text-muted">
            <!-- Usuario (nombre): la persona de contacto; dos siluetas
            quedan para "Personas" (cubiertos). -->
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="h-3 w-3 shrink-0" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg>Nombre
          </span>
          <input class="rounded border border-line-strong bg-surface text-fg px-2 py-1" type="text" bind:value={draft.nombre} required />
        </label>
        <!-- for= al input tel: un <label> que ENVUELVE al widget
        reenvía el click del título al primer activable del widget (la
        banderita) y abre el dropdown — bug reparado. -->
        <label class="col-span-2 flex flex-col gap-1" for="tel-dashboard">
          <span class="flex items-center gap-1 text-muted">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="h-3 w-3 shrink-0" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" /></svg>Teléfono
          </span>
          <InputTelefono bind:value={draft.telefono} inputId="tel-dashboard" />
        </label>
        <label class="flex flex-col gap-1">
          <span class="flex items-center gap-1 text-muted">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="h-3 w-3 shrink-0" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /></svg>Fecha
          </span>
          <input class="rounded border border-line-strong bg-surface text-fg px-2 py-1" type="date" bind:value={draft.fecha} required />
        </label>
        <label class="flex flex-col gap-1">
          <span class="flex items-center gap-1 text-muted">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="h-3 w-3 shrink-0" aria-hidden="true"><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></svg>Hora
          </span>
          <input class="rounded border border-line-strong bg-surface text-fg px-2 py-1" type="time" bind:value={draft.hora} required />
        </label>
        <label class="flex flex-col gap-1">
          <span class="flex items-center gap-1 text-muted">
            <!-- Usuarios (personas/cubiertos): dos siluetas, distinta
            de la silueta sola de "Nombre". -->
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="h-3 w-3 shrink-0"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>Personas
          </span>
          <input class="rounded border border-line-strong bg-surface text-fg px-2 py-1" type="number" min="1" max="200" bind:value={draft.personas} required />
        </label>
        <div class="flex flex-col gap-1">
          <span class="flex items-center gap-1 text-muted">
            <!-- Bandera (estado): el color lo da el select de abajo. -->
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="h-3 w-3 shrink-0" aria-hidden="true"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" /><line x1="4" y1="22" x2="4" y2="15" /></svg>Estado
          </span>
          <!-- Un <select> nativo no puede mostrar la bullet de color de la
          tag: el listbox propio sí (SelectEstado). -->
          <SelectEstado
            id="estado-drawer"
            label="Estado"
            value={draft.estado}
            estados={leyenda}
            onchange={(slug) => (draft.estado = slug)}
          />
        </div>
        <!-- T3 (sector-ubicacion): Sector → Ubicación, ambos selects. La
        ubicación queda deshabilitada sin sector y sus opciones son sólo
        las del sector elegido (S3). "Sin asignar" = "" en el draft. -->
        <label class="flex flex-col gap-1">
          <span class="flex items-center gap-1 text-muted">
            <!-- Grilla/planos (sector): la zona del salón; el punto de
            mapa queda para la ubicación puntual. -->
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="h-3 w-3 shrink-0" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" /><line x1="3" y1="9" x2="21" y2="9" /><line x1="9" y1="21" x2="9" y2="9" /></svg>Sector
          </span>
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
        <label class="flex flex-col gap-1">
          <span class="flex items-center gap-1 text-muted">
            <!-- Mismo punto de mapa que la pastilla de ubicación. -->
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="h-3 w-3 shrink-0"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Ubicación
          </span>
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
        <!-- T8 (S9/S10): Seña y Motivo, el par previo a Detalles —
        conserva el ritmo de pares del grid. Seña: pesos enteros
        (min 0, step 100), vacío = sin seña (NULL en el backend).
        Motivo: etiqueta rápida libre, máx 60. -->
        <label class="flex flex-col gap-1">
          <span class="flex items-center gap-1 text-muted">
            <!-- Misma billetera que la pastilla de seña del panel. -->
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="h-3 w-3 shrink-0" aria-hidden="true"><path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1" /></svg>Seña abonada ($)
          </span>
          <InputDinero bind:value={draft.sena_abonada} />
        </label>
        <label class="flex flex-col gap-1">
          <span class="flex items-center gap-1 text-muted">
            <!-- Mismo recibo que la pastilla de acordado del panel. -->
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="h-3 w-3 shrink-0" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" /></svg>Total Acordado ($)
          </span>
          <InputDinero bind:value={draft.total_acordado} />
        </label>
        <label class="flex flex-col gap-1">
          <span class="flex items-center gap-1 text-muted">
            <!-- Misma etiqueta que la pastilla de motivo del panel. -->
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="h-3 w-3 shrink-0" aria-hidden="true"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.83z" /><line x1="7" y1="7" x2="7.01" y2="7" /></svg>Motivo
          </span>
          <input
            class="rounded border border-line-strong bg-surface text-fg px-2 py-1"
            type="text"
            maxlength="60"
            bind:value={draft.motivo}
            placeholder="Ej. Cumple, Despedida, Cena…"
          />
        </label>
        <label class="col-span-2 flex flex-col gap-1">
          <span class="flex items-center gap-1 text-muted">
            <!-- Mismo lápiz que el área de detalles del panel. -->
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="h-3 w-3 shrink-0" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" /></svg>Detalles / Notas Operativas
          </span>
          <!-- Descripción libre: textarea con alto automático (envuelve
          el texto y crece con el contenido). maxlength = límite real
          del backend (app/schemas.py). -->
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
          <span class="flex items-center gap-1 text-muted">
            <!-- Campana (recordatorio). -->
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="h-3 w-3 shrink-0" aria-hidden="true"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 0 1-3.46 0" /></svg>Enviar recordatorio por WhatsApp
          </span>
        </label>
      </div>
    </div>

    <!-- Acciones fijas al pie: el formulario scrollea arriba, los botones
    no se van con el scroll. -->
    <div class="shrink-0 space-y-2 border-t border-line px-5 py-4">
      <div class="flex gap-2">
        <button
          type="submit"
          class="flex-1 rounded bg-brand px-3 py-2 font-medium text-on-brand hover:bg-brand-hover disabled:opacity-50"
          disabled={guardando}
        >{guardando ? "Guardando…" : modo === "crear" ? "Crear reserva" : "Guardar"}</button>
        {#if modo === "editar"}
          <button
            type="button"
            class="rounded border px-3 py-2 font-medium disabled:opacity-50 {confirmandoEliminar ? 'border-danger bg-danger text-on-brand' : 'border-danger-soft bg-danger-surface text-danger-text hover:bg-danger-soft'}"
            onclick={eliminar}
            disabled={guardando}
          >{confirmandoEliminar ? "¿Seguro? Click de nuevo" : "Eliminar"}</button>
        {/if}
      </div>
      {#if modo === "editar" && seleccionada}
        <button
          type="button"
          class="w-full rounded border border-line-strong bg-surface text-fg px-3 py-2 text-sm font-medium hover:bg-surface-hover"
          onclick={() => abrirChat(seleccionada!)}
        >Abrir chat en Chatwoot</button>
      {/if}
    </div>
  </form>
</div>

<!-- Aviso único y efímero: fijo abajo a la izquierda (sobre el pie del
sidebar, que desde T5.3 lleva el engranaje) para no quedar tapado. -->
{#if toast}
  <div
    class="fixed bottom-4 left-4 z-[60] max-w-[min(24rem,calc(100vw-6rem))] rounded-lg border border-line px-3 py-2 text-sm shadow-md {toast.tipo === 'ok' ? 'text-ok-text bg-ok-surface' : 'text-danger-text bg-danger-surface'}"
    role="status"
  >{toast.texto}</div>
{/if}

<!-- T5.3 (S16): el engranaje dejó de flotar: vive en el pie del sidebar,
a la izquierda de la caja de usuario (ver el footer del aside). -->
