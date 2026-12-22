<script lang="ts">
  /**
   * Panel "Resumen Diario" (resumen-diario T4): tres KPI del día —
   * fecha de servicio, total de reservas (con señas, llegadas y filtro
   * por estado) y cantidad de personas (con barra por sector) — más el
   * panel de detalles de cada reserva con filtro por sector, buscador
   * y la acción "Marcar llegada" (S5).
   *
   * Estilo: estructura y proporciones del artboard
   * `01 · Resumen Diario — 1440`; los colores SIEMPRE por los tokens
   * del proyecto (tokens.css) y los helpers de reservas.ts.
   */
  import {
    COLOR_PUNTO_SIN_ASIGNAR,
    COLOR_SIN_ASIGNAR,
    coloresDeSectores,
    coloresEstado,
    nombreDeEstado,
    type Reserva,
    type SectorConfig,
  } from "./reservas";

  interface Props {
    /** Todas las reservas (el panel filtra por su día seleccionado). */
    reservas: Reserva[];
    /** Slugs de los estados configurados (para los chips del filtro). */
    estados: string[];
    /** Sectores configurados, en su orden (colores y select). */
    sectores: SectorConfig[];
    /** Aforo configurable (S6): alimenta `N%` y `de M cap.`. */
    aforo: number;
    /** Slug del estado que asigna "Marcar llegada" (S5); null = sin
     * acción (y sin renglón de llegadas). */
    estadoLlegada: string | null;
    onAbrir: (r: Reserva) => void;
    onMarcarLlegada: (r: Reserva) => void;
  }

  let { reservas, estados, sectores, aforo, estadoLlegada, onAbrir, onMarcarLlegada }: Props =
    $props();

  // --- día seleccionado (hoy por defecto) + navegación ---

  function pad(n: number): string {
    return String(n).padStart(2, "0");
  }

  /** A ISO local del día de HOY (no UTC: la fecha es una del calenario
   * de la casa, la misma convención del resto del dashboard). */
  function hoyISO(): string {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  let fecha = $state(hoyISO());

  /** "2026-12-11" → [2026, 12, 11] sin Date (evita el desfase UTC del
   * parseo ISO). */
  function partes(f: string): [number, number, number] {
    const [a, m, d] = f.split("-").map(Number) as unknown as [number, number, number];
    return [a, m, d];
  }

  function diaVecino(delta: number): string {
    const [base, mes, dia] = partes(fecha);
    const d = new Date(base, mes - 1, dia + delta);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function capitalizar(s: string): string {
    return s.charAt(0).toLocaleUpperCase("es") + s.slice(1);
  }

  function fechaDe(f: string): Date {
    const [base, mes, dia] = partes(f);
    return new Date(base, mes - 1, dia);
  }

  const diaSemana = $derived(capitalizar(fechaDe(fecha).toLocaleDateString("es", { weekday: "long" })));
  const fechaLarga = $derived(
    capitalizar(
      fechaDe(fecha).toLocaleDateString("es", { day: "numeric", month: "long", year: "numeric" }),
    ),
  );

  // --- totales del día ---

  const delDia = $derived(reservas.filter((r) => r.fecha === fecha));
  /** Slug del estado base de cancelación: fila atenuada y fuera del
   * aforo (los slugs base son inmutables, ver `estados_reserva`). */
  const CANCELADA = "cancelada";
  /** Las canceladas no ocupan lugar. El artboard lo pinnea con números:
   * 5 reservas que suman 106 cubiertos, pero el KPI dice 91 personas
   * (= 106 − 15 de la cancelada) y 76% de 120 de aforo. Por eso el total
   * de personas, el aforo y la barra por sector cuentan sólo las que
   * efectivamente vienen; el total de reservas y la lista sí las incluyen
   * (atenuadas), y las señas se suman sobre todas. */
  const vigentes = $derived(delDia.filter((r) => r.estado !== CANCELADA));
  const personas = $derived(vigentes.reduce((acc, r) => acc + r.personas, 0));
  const senas = $derived(delDia.reduce((acc, r) => acc + (r.sena_abonada ?? 0), 0));
  /** Total acordado del día: suma sobre TODAS las del día (igual criterio
  * que las señas — es información, no aforo). */
  const acordado = $derived(delDia.reduce((acc, r) => acc + (r.total_acordado ?? 0), 0));
  /** S5: el renglón cuenta las reservas del día que YA están en el
   * estado configurado — exactamente lo mismo que asigna la acción. El
   * denominador son las vigentes: el artboard muestra "1 de 4 llegaron"
   * con 5 reservas (la cancelada no puede llegar). */
  const llegaron = $derived(
    estadoLlegada ? vigentes.filter((r) => r.estado === estadoLlegada).length : 0,
  );
  const porcentaje = $derived(aforo > 0 ? Math.round((personas / aforo) * 100) : 0);

  /** Reservas del día por estado: es el número entre paréntesis de cada
   * chip del filtro. Cuenta TODAS las del día (las canceladas también —
   * su chip existe y tiene que decir cuántas son). */
  const porEstado = $derived.by(() => {
    const mapa = new Map<string, number>();
    for (const r of delDia) mapa.set(r.estado, (mapa.get(r.estado) ?? 0) + 1);
    return mapa;
  });

  function formatoARS(n: number): string {
    return `$${new Intl.NumberFormat("es-AR").format(n)}`;
  }

  // --- sectores: totales, colores y barra (T4) ---

  const colores = $derived(coloresDeSectores(sectores));

  const talla = $derived.by(() => {
    const porSlug = new Map<string, number>();
    for (const r of vigentes) if (r.sector) porSlug.set(r.sector, (porSlug.get(r.sector) ?? 0) + r.personas);
    const leyenda = sectores.map((s) => ({
      nombre: s.nombre,
      color: colores.get(s.slug) ?? COLOR_SIN_ASIGNAR,
      total: porSlug.get(s.slug) ?? 0,
    }));
    const sinAsignar = vigentes.reduce((acc, r) => acc + (r.sector ? 0 : r.personas), 0);
    // La barra sólo muestra segmentos con gente; la leyenda SIEMPRE
    // lista todos los sectores (aunque esté en 0) + "Sin asignar".
    const segmentos = [
      ...leyenda.filter((t) => t.total > 0),
      ...(sinAsignar > 0 ? [{ nombre: "Sin asignar", color: COLOR_SIN_ASIGNAR, total: sinAsignar }] : []),
    ];
    return { leyenda, sinAsignar, segmentos };
  });

  const anchoSegmento = (total: number): string =>
    personas > 0 ? `${(total / personas) * 100}%` : "0%";

  // --- filtros de la lista (estado, sector y buscador) ---

  /** null = "Todas"; un slug = sólo ese estado. */
  let filtroEstado = $state<string | null>(null);

  // --- barra propia de la tira de chips ---
  // Los scrollbars nativos son overlay en Linux: no ocupan lugar ni se ven
  // (ni se pueden arrastrar) hasta scrollear. Como las opciones pueden no
  // entrar, la barra se dibuja acá: pista + thumb arrastrable, siempre
  // visible cuando hay desborde.
  let tiraEl = $state<HTMLDivElement | null>(null);
  let pistaEl = $state<HTMLDivElement | null>(null);
  let metrica = $state({ izquierda: 0, ancho: 0, visible: 0 });

  function medirTira(): void {
    if (!tiraEl) return;
    metrica = {
      izquierda: tiraEl.scrollLeft,
      ancho: tiraEl.scrollWidth,
      visible: tiraEl.clientWidth,
    };
  }

  $effect(() => {
    if (!tiraEl) return;
    medirTira();
    const observador = new ResizeObserver(medirTira);
    observador.observe(tiraEl);
    return () => observador.disconnect();
  });

  // Los chips cambian con la lista de estados: re-medir tras el render.
  $effect(() => {
    void estados;
    if (tiraEl) queueMicrotask(medirTira);
  });

  const hayDesborde = $derived(metrica.ancho > metrica.visible + 1);
  const anchoThumb = $derived(
    metrica.ancho > 0 ? (metrica.visible / metrica.ancho) * 100 : 100,
  );
  const izqThumb = $derived(
    hayDesborde && metrica.ancho > metrica.visible
      ? (metrica.izquierda / (metrica.ancho - metrica.visible)) * (100 - anchoThumb)
      : 0,
  );

  /** Arrastre del thumb (y salto seco al clickear la pista). */
  function arrastrarTira(e: PointerEvent): void {
    if (!tiraEl || !pistaEl) return;
    const carril = pistaEl.getBoundingClientRect().width;
    const thumbPx = (carril * metrica.visible) / metrica.ancho;
    const viaje = Math.max(1, carril - thumbPx);
    const recorrido = metrica.ancho - metrica.visible;
    if ((e.target as HTMLElement).dataset.thumb !== "1") {
      const x = e.clientX - pistaEl.getBoundingClientRect().left - thumbPx / 2;
      tiraEl.scrollLeft = Math.min(1, Math.max(0, x / viaje)) * recorrido;
      medirTira();
      return;
    }
    e.preventDefault();
    const x0 = e.clientX;
    const desde = tiraEl.scrollLeft;
    const alMover = (ev: PointerEvent) => {
      if (tiraEl) tiraEl.scrollLeft = desde + ((ev.clientX - x0) / viaje) * recorrido;
    };
    const alSoltar = () => {
      window.removeEventListener("pointermove", alMover);
      window.removeEventListener("pointerup", alSoltar);
    };
    window.addEventListener("pointermove", alMover);
    window.addEventListener("pointerup", alSoltar);
  }
  /** "" = todos; SECTOR_SIN = sólo sin asignar; un slug = ese sector. */
  let filtroSector = $state("");
  let busqueda = $state("");

  const SECTOR_SIN = "__sin__";

  const nombresUbicacion = $derived.by(() => {
    const map = new Map<string, string>();
    for (const s of sectores) for (const u of s.ubicaciones) map.set(u.slug, u.nombre);
    return map;
  });

  function nombreDeSector(slug: string): string {
    return sectores.find((s) => s.slug === slug)?.nombre ?? slug;
  }

  /** Matches sin acento (T4): "jose" encuentra "José". */
  function normalizar(s: string): string {
    return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  }

  const visibles = $derived.by(() => {
    const q = normalizar(busqueda.trim());
    return delDia
      .filter((r) => filtroEstado === null || r.estado === filtroEstado)
      .filter((r) =>
        filtroSector === "" || (filtroSector === SECTOR_SIN ? !r.sector : r.sector === filtroSector),
      )
      .filter((r) => {
        if (!q) return true;
        const campos = [
          r.nombre,
          r.telefono,
          r.motivo ?? "",
          r.detalles ?? "",
          r.ubicacion ? (nombresUbicacion.get(r.ubicacion) ?? r.ubicacion) : "",
          // El placeholder promete "seña": se busca tanto el monto crudo
          // como el formateado ("447042" y "$447.042").
          r.sena_abonada != null ? String(r.sena_abonada) : "",
          r.sena_abonada != null ? formatoARS(r.sena_abonada) : "",
          // El total acordado se busca igual que la seña (monto crudo y
          // formateado).
          r.total_acordado != null ? String(r.total_acordado) : "",
          r.total_acordado != null ? formatoARS(r.total_acordado) : "",
        ];
        return campos.some((c) => normalizar(c).includes(q));
      })
      // Orden del panel (T4): por hora y, a iguales, por nombre.
      .sort((a, b) => a.hora.localeCompare(b.hora) || a.nombre.localeCompare(b.nombre, "es"));
  });

  function hhmm(h: string): string {
    return h.slice(0, 5);
  }

  /** Llegada (S5): al marcar, la reserva ya queda en `estadoLlegada` y
   * la fila muestra "Llegó" deshabilitado. Si no hay estado configurado
   * el botón ni siquiera se renderiza. */
  function llega(r: Reserva): boolean {
    return estadoLlegada !== null && r.estado === estadoLlegada;
  }

  function marcar(r: Reserva, e: Event): void {
    e.stopPropagation();
    onMarcarLlegada(r);
  }
</script>

<!-- Las 3 KPI comparten UNA tarjeta (el artboard las une con divisores
verticales de 1px). Esquinas rectas: la convención del dashboard. -->
<div class="grid grid-cols-1 divide-y divide-line border border-line bg-surface lg:grid-cols-3 lg:divide-x lg:divide-y-0">
  <!-- 1 · FECHA DE SERVICIO: día + fecha larga + navegación -->
  <section class="flex flex-col gap-5 p-4" aria-label="Fecha de servicio">
    <div class="flex items-center justify-between gap-2">
      <h2 class="text-[10px] font-semibold uppercase tracking-wider text-muted">Fecha de servicio</h2>
      <div class="flex items-center gap-1">
        <button
          type="button"
          class="rounded border border-line px-2 py-0.5 text-xs text-muted hover:bg-surface-hover"
          aria-label="Día anterior"
          onclick={() => (fecha = diaVecino(-1))}
        ><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" class="h-3.5 w-3.5"><path d="M15 19l-7-7 7-7" /></svg></button>
        <!-- L11: como en Tareas, «Hoy» entre las flechas salta al día actual. -->
        <button
          type="button"
          data-testid="boton-hoy"
          class="rounded border border-line px-2 py-0.5 text-xs text-muted hover:bg-surface-hover"
          aria-label="Ir a hoy"
          onclick={() => (fecha = hoyISO())}
        >Hoy</button>
        <button
          type="button"
          class="rounded border border-line px-2 py-0.5 text-xs text-muted hover:bg-surface-hover"
          aria-label="Día siguiente"
          onclick={() => (fecha = diaVecino(1))}
        ><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" class="h-3.5 w-3.5"><path d="M9 5l7 7-7 7" /></svg></button>
      </div>
    </div>
    <!-- El bloque de fecha queda pegado a la izquierda y centrado en el
    espacio vertical libre de la tarjeta (como lo ven los otros KPI). -->
    <div class="flex flex-1 flex-col justify-center">
      <p class="text-3xl text-fg" data-testid="dia-semana">{diaSemana}</p>
      <p class="mt-1 text-sm text-muted" data-testid="fecha-larga">{fechaLarga}</p>
    </div>
  </section>

  <!-- 2 · TOTAL DE RESERVAS: cantidad + señas + llegadas + filtro por estado -->
  <section class="flex flex-col gap-4 p-4" aria-label="Total de reservas">
    <div class="flex items-center justify-between gap-2">
      <h2 class="text-[10px] font-semibold uppercase tracking-wider text-muted">Total de reservas</h2>
      <span class="rounded border border-ok/35 bg-ok/10 px-1.5 py-0.5 text-[10px] font-bold text-ok-text" data-testid="chip-senas">
        Señas: {formatoARS(senas)}
      </span>
      <span class="rounded border border-line bg-surface-active px-1.5 py-0.5 text-[10px] font-bold text-fg" data-testid="chip-acordado">
        Acordado: {formatoARS(acordado)}
      </span>
    </div>
    <div class="flex items-end gap-2">
      <span class="text-4xl leading-none text-fg" data-testid="total-reservas">{delDia.length}</span>
      <span class="pb-1 text-[11px] leading-tight text-muted">
        <span data-testid="label-reservas">{delDia.length === 1 ? "Reserva" : "Reservas"}</span>
        {#if estadoLlegada}
          <span class="block font-medium text-warning" data-testid="llegadas">
            {llegaron} de {vigentes.length} llegaron
          </span>
        {/if}
      </span>
    </div>
    <!-- Filtro por estado: tira fija de UNA línea con el mismo tratamiento
    que el selector de vistas del header. Si los estados no entran, se
    arrastran con la barra horizontal — nunca se parte en dos renglones. -->
    <div
      class="losco-strip mt-auto flex items-center gap-0.5 rounded border border-line bg-surface-hover p-0.5"
      role="group"
      aria-label="Filtrar por estado"
      bind:this={tiraEl}
      onscroll={medirTira}
    >
      <button
        type="button"
        class="rounded border px-2 py-1 text-[10px] font-bold {filtroEstado === null
          ? 'border-brand/35 bg-brand/10 text-brand-text'
          : 'border-transparent text-muted hover:bg-surface-active hover:text-fg'}"
        onclick={() => (filtroEstado = null)}
      >Todas</button>
      {#each estados as slug (slug)}
        <button
          type="button"
          class="rounded border px-2 py-1 text-[10px] font-medium {filtroEstado === slug
            ? 'border-brand/35 bg-brand/10 text-brand-text'
            : 'border-transparent text-muted hover:bg-surface-active hover:text-fg'}"
          onclick={() => (filtroEstado = filtroEstado === slug ? null : slug)}
        >
          <i class="mr-1 inline-block h-[5px] w-[5px] rounded-full align-middle" style="background: {coloresEstado(slug).bg}"></i>{nombreDeEstado(slug)}
          <span class="ml-0.5 tabular-nums opacity-60">({porEstado.get(slug) ?? 0})</span>
        </button>
      {/each}
    </div>
    {#if hayDesborde}
      <div
        class="losco-barra"
        role="presentation"
        data-testid="barra-estados"
        bind:this={pistaEl}
        onpointerdown={arrastrarTira}
      >
        <div
          class="losco-barra-thumb"
          data-thumb="1"
          style="width: {anchoThumb}%; margin-left: {izqThumb}%"
        ></div>
      </div>
    {/if}
  </section>

  <!-- 3 · CANTIDAD DE PERSONAS: total, % del aforo y barra por sector -->
  <section class="flex flex-col gap-4 p-4" aria-label="Cantidad de personas">
    <h2 class="text-[10px] font-semibold uppercase tracking-wider text-muted">Cantidad de personas</h2>
    <div class="flex items-end justify-between gap-2">
      <p class="flex items-end gap-2">
        <span class="text-4xl leading-none text-brand" data-testid="total-personas">{personas}</span>
        <span class="pb-1 text-[11px] text-muted" data-testid="label-personas">{personas === 1 ? "persona" : "personas"}</span>
      </p>
      <p class="pb-1 text-right text-[11px] leading-tight">
        <span class="block text-sm text-fg" data-testid="porcentaje">{porcentaje}%</span>
        <span class="text-[10px] text-faint">de {aforo} cap.</span>
      </p>
    </div>
    <div class="mt-auto">
      <!-- Barra apilada: un segmento por sector con gente, "Sin asignar"
      (gris) último. Clamp gracioso: el % mostrado arriba es el real, la
      barra no puede exceder el 100%. -->
      <div
        class="flex h-2 gap-0.5 overflow-hidden rounded-sm bg-surface-active"
        role="img"
        aria-label="Personas por sector"
      >
        {#each talla.segmentos as seg (seg.nombre)}
          <div class="h-full rounded-sm" style="background: {seg.color}; width: {anchoSegmento(seg.total)}; max-width: 100%"></div>
        {/each}
      </div>
      <div class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-muted">
        {#each talla.leyenda as seg (seg.nombre)}
          <span class="inline-flex items-center gap-1.5">
            <i class="inline-block h-[7px] w-[7px] rounded-full" style="background: {seg.color}"></i>{seg.nombre}: {seg.total}
          </span>
        {/each}
        <span class="inline-flex items-center gap-1.5">
          <i class="inline-block h-[7px] w-[7px] rounded-full" style="background: {COLOR_SIN_ASIGNAR}"></i>Sin asignar: {talla.sinAsignar}
        </span>
      </div>
    </div>
  </section>
</div>

<!-- DETALLES DE CADA RESERVA -->
<section class="mt-4 border border-line bg-surface" aria-label="Detalles de cada reserva">
  <div class="flex flex-wrap items-center justify-between gap-3 border-b border-line-weak bg-surface-hover px-4 py-3">
    <div class="flex items-center gap-2.5">
      <span class="h-4 w-0.5 rounded-sm bg-brand" data-testid="acento" aria-hidden="true"></span>
      <h2 class="text-xs font-semibold uppercase tracking-wider text-fg">Detalles de cada reserva</h2>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <select
        class="rounded border border-line-strong bg-surface px-2 py-1 text-xs text-fg"
        aria-label="Filtrar reservas por sector"
        bind:value={filtroSector}
      >
        <option value="">Todos los sectores</option>
        {#each sectores as s (s.slug)}
          <option value={s.slug}>{s.nombre}</option>
        {/each}
        <option value={SECTOR_SIN}>Sin asignar</option>
      </select>
      <div class="relative">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" class="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-faint"><path d="M21 21l-4.35-4.35M17 10a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
        <input
          type="text"
          class="w-64 rounded border border-line-strong bg-surface py-1 pl-7 pr-7 text-xs text-fg placeholder:text-faint"
          placeholder="Buscar cliente, mesa, seña o nota…"
          aria-label="Buscar reserva"
          bind:value={busqueda}
        />
        {#if busqueda}
          <button
            type="button"
            class="absolute right-1.5 top-1/2 -translate-y-1/2 text-faint hover:text-fg"
            aria-label="Limpiar búsqueda"
            onclick={() => (busqueda = "")}
          >✕</button>
        {/if}
      </div>
    </div>
  </div>

  {#if visibles.length === 0 && delDia.length === 0}
    <!-- Vacío (copy del artboard): sin reservas para la fecha -->
    <div class="px-6 py-12 text-center">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" class="mx-auto h-6 w-6 text-faint"><path d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>
      <h3 class="mt-3 text-sm font-semibold text-fg">No hay reservas en esta fecha</h3>
      <p class="mt-1 text-xs text-muted">Podés agregar una nueva reserva para este día o volver al calendario mensual para ver todo el mes.</p>
    </div>
  {:else if visibles.length === 0}
    <p class="px-6 py-8 text-center text-xs text-faint">Ninguna reserva coincide con los filtros.</p>
  {:else}
    <ul>
      {#each visibles as r (r.id)}
        <!-- Fila: rail de 3px con el color del estado, hora grande,
        cliente y chips; el click (fuera de la acción) abre el drawer. -->
        <li
          class="flex cursor-pointer border-b border-line-weak last:border-b-0 hover:bg-surface-hover {r.estado === CANCELADA ? 'opacity-60' : ''}"
          role="button"
          tabindex="0"
          aria-label="Abrir reserva de {r.nombre}"
          onclick={() => onAbrir(r)}
          onkeydown={(e) => { if (e.key === "Enter") onAbrir(r); }}
        >
          <span class="w-[3px] shrink-0 self-stretch" style="background: {coloresEstado(r.estado).bg}"></span>
          <span class="flex w-24 shrink-0 items-center justify-center gap-1.5 border-r border-line-weak py-4 text-xl text-fg">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="h-3 w-3 shrink-0 text-muted" aria-hidden="true"><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></svg>{hhmm(r.hora)}
          </span>
          <!-- Cantidad de personas: columna igual a la de la hora —
          mismo tamaño, mismo divisor vertical, misma coherencia. -->
          <span class="flex w-16 shrink-0 items-center justify-center gap-1.5 border-r border-line-weak py-4 text-xl text-fg">
            <!-- Silueta: misma que el label "Personas" del modal. -->
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg>{r.personas}
          </span>
          <span class="flex min-w-0 flex-1 flex-col gap-1.5 px-4 py-3">
            <span class="flex items-center gap-2">
              <span class="truncate text-lg text-fg">{r.nombre}</span>
              <span
                class="shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium"
                style="background: color-mix(in oklab, {coloresEstado(r.estado).bg} 15%, transparent); border-color: color-mix(in oklab, {coloresEstado(r.estado).bg} 35%, transparent); color: {coloresEstado(r.estado).border}"
              >{nombreDeEstado(r.estado)}</span>
            </span>
            <span class="flex flex-wrap items-center gap-1.5">
              <!-- gap real (no un espacio en el texto): el separador
              quedaba pegado al sector — "Terrazza›Bajo techo". -->
              <span class="inline-flex items-center gap-1.5 rounded border border-line bg-surface-active px-1.5 py-0.5 text-[10px] text-muted">
                <!-- Punto de mapa (ubicación): reemplaza a la bullet redonda
                y conserva el mismo color de sector (o el gris de "sin
                asignar") — identifica de un vistazo qué pastilla es. -->
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.5"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  class="h-2.5 w-2.5 shrink-0"
                  style="color: {r.sector
                    ? (colores.get(r.sector) ?? COLOR_SIN_ASIGNAR)
                    : COLOR_PUNTO_SIN_ASIGNAR}"
                ><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>
                {#if r.sector}
                  <span>{nombreDeSector(r.sector)}</span>
                  {#if r.ubicacion}
                    <span class="text-faint" aria-hidden="true">›</span>
                    <span class="font-medium text-fg">{nombresUbicacion.get(r.ubicacion) ?? r.ubicacion}</span>
                  {/if}
                {:else}
                  <span>Sin asignar</span>
                {/if}
              </span>

              {#if r.sena_abonada != null}
                <span class="inline-flex items-center gap-1 rounded border border-line bg-surface-active px-1.5 py-0.5 text-[10px] font-semibold text-ok-text">
                  <!-- Billetera (seña): dinero parcial de la reserva. -->
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="h-2.5 w-2.5 shrink-0" aria-hidden="true"><path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1" /></svg>Seña {formatoARS(r.sena_abonada)}
                </span>
              {/if}
              {#if r.total_acordado != null}
                <span class="inline-flex items-center gap-1 rounded border border-line bg-surface-active px-1.5 py-0.5 text-[10px] font-semibold text-fg">
                  <!-- Recibo (acordado): el monto total pactado. -->
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="h-2.5 w-2.5 shrink-0" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" /></svg>Acordado {formatoARS(r.total_acordado)}
                </span>
              {/if}
              {#if r.motivo}
                <span class="inline-flex items-center gap-1 rounded border border-line bg-surface-active px-1.5 py-0.5 text-[10px] text-muted">
                  <!-- Etiqueta (motivo): es una etiqueta rápida. -->
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="h-2.5 w-2.5 shrink-0" aria-hidden="true"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.83z" /><line x1="7" y1="7" x2="7.01" y2="7" /></svg>{r.motivo}
                </span>
              {/if}
            </span>
          </span>
          <!-- Detalles / notas operativas: su propio área, ocupa todo el
          espacio libre hasta la columna de "Marcar llegada" (no un chip
          más): es la nota operativa del día, se lee sin abrir el drawer.
          Vacío = área vacía, la fila no cambia de alto. -->
          <span class="flex min-w-0 flex-1 items-center px-4 py-3">
            {#if r.detalles}
              <span class="flex items-start gap-1.5 line-clamp-2 whitespace-pre-line text-xs text-muted" title={r.detalles}>
                <!-- Lápiz (detalles): nota operativa; reemplaza al emoji. -->
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" /></svg>{r.detalles}
              </span>
            {/if}
          </span>
          <!-- Una reserva cancelada no puede llegar: marcaría el estado de
          llegada sobre un grupo que no viene (y volvería al conteo). -->
          {#if estadoLlegada && r.estado !== CANCELADA}
            <span class="flex w-52 shrink-0 items-center justify-end px-4">
              {#if llega(r)}
                <button
                  type="button"
                  disabled
                  class="rounded border px-2.5 py-1 text-[10px] font-medium"
                  style="background: color-mix(in oklab, {coloresEstado(r.estado).bg} 15%, transparent); border-color: color-mix(in oklab, {coloresEstado(r.estado).bg} 35%, transparent); color: {coloresEstado(r.estado).border}"
                >Llegó</button>
              {:else}
                <button
                  type="button"
                  class="rounded border border-line-strong px-2.5 py-1 text-[10px] text-muted hover:bg-surface-active hover:text-fg"
                  data-testid="marcar-llegada"
                  onclick={(e) => marcar(r, e)}
                >Marcar llegada</button>
              {/if}
            </span>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</section>
