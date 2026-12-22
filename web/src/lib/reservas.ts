/**
 * Tipos y helpers compartidos del calendario (dashboard e iframe).
 *
 * T5 (tags-estados-sync): los estados ya NO son un enum fijo — la lista
 * configurable vive en la tabla `estados_reserva` del backend y se carga
 * con `cargarEstados()` (GET /api/estados en el dashboard, /iframe/
 * estados.json?key=… en el iframe). `coloresEstado`/`nombreDeEstado`
 * resuelven SIEMPRE un estilo: estado base → color conocido; estado con
 * `color` configurado → ese color; estado desconocido → color
 * determinista por hash del slug (nunca undefined).
 */

export type Estado = string;

export type Planta = "alta" | "baja" | null;

export interface Reserva {
  id: number;
  nombre: string;
  telefono: string;
  /** ISO date, ej: 2026-11-20 */
  fecha: string;
  /** ISO time, ej: 21:30 */
  hora: string;
  personas: number;
  estado: Estado;
  detalles?: string | null;
  /** T3: slugs de sector/ubicación (NULL en la base cuando no hay). */
  sector?: string | null;
  ubicacion?: string | null;
  /** S8/S9/S10 (sector-ubicacion): seña en pesos enteros y motivo corto.
   * NULL = sin seña / sin motivo. Los agrega el backend de T7. */
  sena_abonada?: number | null;
  /** Total acordado en pesos (opcional, NULL = sin total). */
  total_acordado?: number | null;
  motivo?: string | null;
  enviar_recordatorio?: boolean;
  planta?: Planta;
}

export interface EstiloEstado {
  bg: string;
  border: string;
  label: string;
}

/** Una fila de la tabla configurada (los endpoints del backend devuelven
 * exactamente estos campos — /api/estados agrega id y es_base). */
export interface EstadoConfig {
  nombre: string;
  slug: string;
  etiqueta_chatwoot: string | null;
  color: string | null;
  envia_recordatorio: boolean;
}

/** T3 (sector-ubicacion): una ubicación pertenece a un sector — al elegir
 * el Sector, el select de Ubicación muestra sólo las de ese sector. Los
 * endpoints devuelven exactamente estos campos (GET /api/sectores anida
 * las ubicaciones dentro de cada sector). */
export interface UbicacionConfig {
  id: number;
  sector_slug: string;
  nombre: string;
  slug: string;
  orden: number;
}

export interface SectorConfig {
  id: number;
  nombre: string;
  slug: string;
  orden: number;
  ubicaciones: UbicacionConfig[];
}

/** Umbrales de capacidad (regla de Valen, S del feature doc). */
export const CAPACIDAD_AVISO = 80;
export const CAPACIDAD_MAXIMA = 100;

/** Reporte de Valen 2026-12-22: con la cookie vencida el dashboard se
 * quedaba mudo (calendario "vacío", "logueado pero a la vez no"). Un 401
 * de la API significa sesión vencida: ir al login, que explica el
 * motivo y deja re-entrar limpio. */
export function esSesionVencida(res: Response): boolean {
  return res.status === 401;
}

export function irAlLogin(): void {
  window.location.href = "/login?expiro=1";
}

/** Colores de los 3 estados base: fallback permanente si el backend no
 * responde o aún no cargó la lista configurable. */
export const COLORES_ESTADO: Record<string, EstiloEstado> = {
  pendiente: { bg: "#f0a500", border: "#c98a00", label: "Pendiente" },
  cancelada: { bg: "#e54666", border: "#c22b4e", label: "Cancelada" },
  confirmada: { bg: "#00b877", border: "#009161", label: "Confirmada (oficial)" },
};

/** Fallback de estados (misma lista que siembra el backend). */
export const ESTADOS: Estado[] = ["pendiente", "confirmada", "cancelada"];

/** Paleta para estados custom sin color configurado: determinista por
 * hash del slug (mismo slug → mismo color en cualquier cliente). */
const PALETA: { bg: string; border: string }[] = [
  { bg: "#6366f1", border: "#4f46e5" }, // indigo
  { bg: "#0ea5e9", border: "#0284c7" }, // sky
  { bg: "#a855f7", border: "#9333ea" }, // purple
  { bg: "#f97316", border: "#ea580c" }, // orange
  { bg: "#14b8a6", border: "#0d9488" }, // teal
  { bg: "#ec4899", border: "#db2777" }, // pink
];

/** Paleta fija de sectores para el Resumen Diario (resumen-diario T4):
 * el color depende de la POSICIÓN del sector en el orden configurado —
 * determinista y estable aunque el usuario renombre un sector. */
const PALETA_SECTORES = [
  "#5b5bd6", // 1º violeta (artboard)
  "#ffc53d", // 2º ámbar (artboard)
  // El teal #12A594 queda reservado para "Sin asignar" (así lo usa el
  // artboard: violeta / ámbar / teal con dos sectores configurados).
  "#f76b15", // 3º naranja
  "#0ea5e9", // 4º cielo
  "#a855f7", // 5º violeta claro
  "#ec4899", // 6º rosa
  "#14b8a6", // 7º turquesa
];

/** Teal del artboard para "Sin asignar" en la leyenda y la barra de
 * sectores del Resumen Diario (el artboard lo pinta igual que los
 * sectores, no en gris). */
export const COLOR_SIN_ASIGNAR = "#12a594";

/** El artboard usa un gris apagado para el puntito del pill "Sin asignar"
 * dentro de la fila (la leyenda y la barra sí van en teal): la fila marca
 * la ausencia de sector, la barra muestra su porción del salón. */
export const COLOR_PUNTO_SIN_ASIGNAR = "#71717a";

/** Mapa slug → color por posición en el orden configurado; si hubiera
 * más sectores que colores, la paleta cicla. */
export function coloresDeSectores(sectores: { slug: string }[]): Map<string, string> {
  const mapa = new Map<string, string>();
  sectores.forEach((s, i) => mapa.set(s.slug, PALETA_SECTORES[i % PALETA_SECTORES.length]));
  return mapa;
}

let configurados: EstadoConfig[] | null = null;

/** Sectores configurados; arranca vacío (vacío = sin sectores, no error). */
let sectoresConfig: SectorConfig[] = [];

function hashSlug(slug: string): number {
  let hash = 0;
  for (let i = 0; i < slug.length; i++) hash = (hash * 31 + slug.charCodeAt(i)) >>> 0;
  return hash;
}

function hexValido(valor: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(valor);
}

/** Oscurece un hex para el borde (misma relación visual que los base). */
function oscurecer(hex: string, factor = 0.75): string {
  const n = hex.replace("#", "");
  const canales = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16));
  const oscuro = canales.map((c) => Math.round(c * factor));
  return `#${oscuro.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

function filasNormalizadas(rows: unknown): EstadoConfig[] {
  if (!Array.isArray(rows)) return [];
  const filas: EstadoConfig[] = [];
  for (const row of rows) {
    if (typeof row !== "object" || row === null) continue;
    const r = row as Record<string, unknown>;
    if (typeof r.slug !== "string" || typeof r.nombre !== "string") continue;
    filas.push({
      nombre: r.nombre,
      slug: r.slug,
      etiqueta_chatwoot: typeof r.etiqueta_chatwoot === "string" ? r.etiqueta_chatwoot : null,
      color: typeof r.color === "string" ? r.color : null,
      envia_recordatorio: r.envia_recordatorio === true,
    });
  }
  return filas;
}

/** Descarga la lista configurable del backend (una vez por carga del
 * componente). Devuelve true si quedó cargada. Nunca lanza: si falla,
 * el fallback de los 3 estados base sigue valiendo. */
export async function cargarEstados(url: string): Promise<boolean> {
  try {
    const res = await fetch(url);
    if (!res.ok) return false;
    const filas = filasNormalizadas(await res.json());
    if (filas.length === 0) return false;
    configurados = filas;
    return true;
  } catch {
    return false;
  }
}

function sectoresNormalizados(rows: unknown): SectorConfig[] {
  if (!Array.isArray(rows)) return [];
  const filas: SectorConfig[] = [];
  for (const row of rows) {
    if (typeof row !== "object" || row === null) continue;
    const r = row as Record<string, unknown>;
    if (typeof r.slug !== "string" || typeof r.nombre !== "string") continue;
    // Ubicaciones: se tolera que falten, pero cada una tiene que tener
    // los mismos invariantes que el sector (nombre y slug string).
    const ubicaciones: UbicacionConfig[] = [];
    if (Array.isArray(r.ubicaciones)) {
      for (const u of r.ubicaciones) {
        if (typeof u !== "object" || u === null) continue;
        const ru = u as Record<string, unknown>;
        if (typeof ru.slug !== "string" || typeof ru.nombre !== "string") continue;
        ubicaciones.push({
          id: typeof ru.id === "number" ? ru.id : 0,
          sector_slug: typeof ru.sector_slug === "string" ? ru.sector_slug : r.slug,
          nombre: ru.nombre,
          slug: ru.slug,
          orden: typeof ru.orden === "number" ? ru.orden : 0,
        });
      }
    }
    filas.push({
      id: typeof r.id === "number" ? r.id : 0,
      nombre: r.nombre,
      slug: r.slug,
      orden: typeof r.orden === "number" ? r.orden : 0,
      ubicaciones,
    });
  }
  return filas;
}

/** Descarga la lista de sectores (con sus ubicaciones anidadas). Nunca
 * lanza: si falla, los selects muestran sólo "Sin asignar". Devuelve true
 * si quedó cargada alguna fila (una lista vacía es válida, no un fallo). */
export async function cargarSectores(url: string): Promise<boolean> {
  try {
    const res = await fetch(url);
    if (!res.ok) return false;
    sectoresConfig = sectoresNormalizados(await res.json());
    return sectoresConfig.length > 0;
  } catch {
    return false;
  }
}

/** Los sectores configurados (vacío si el backend no cargó). */
export function sectoresConfigurados(): SectorConfig[] {
  return sectoresConfig;
}

/** Ubicaciones de un sector dado (vacío si el sector no existe). */
export function ubicacionesDeSector(sectorSlug: string): UbicacionConfig[] {
  return sectoresConfig.find((s) => s.slug === sectorSlug)?.ubicaciones ?? [];
}

/** El nombre (label) del estado: configurado > base > el slug crudo. */
export function nombreDeEstado(slug: string): string {
  return (
    configurados?.find((c) => c.slug === slug)?.nombre ?? COLORES_ESTADO[slug]?.label ?? slug
  );
}

/** Los slugs configurados (o el fallback base si el backend no cargó). */
export function nombresDeEstados(): Estado[] {
  return configurados?.map((c) => c.slug) ?? ESTADOS;
}

/** El color del estado: color configurado > base > paleta por hash.
 * Nunca devuelve undefined — estados desconocidos siempre pintan. */
export function coloresEstado(slug: string): { bg: string; border: string } {
  const colorConfig = configurados?.find((c) => c.slug === slug)?.color;
  if (colorConfig && hexValido(colorConfig)) {
    return { bg: colorConfig, border: oscurecer(colorConfig) };
  }
  const base = COLORES_ESTADO[slug];
  if (base) return { bg: base.bg, border: base.border };
  return { ...PALETA[hashSlug(slug) % PALETA.length] };
}

export function estiloEstado(slug: string): EstiloEstado {
  return { ...coloresEstado(slug), label: nombreDeEstado(slug) };
}

/** Total de personas reservadas por fecha (ISO). */
export function totalPersonasPorDia(reservas: Reserva[]): Map<string, number> {
  const totales = new Map<string, number>();
  for (const r of reservas) {
    totales.set(r.fecha, (totales.get(r.fecha) ?? 0) + r.personas);
  }
  return totales;
}

export function estadoOcupacion(total: number): "ok" | "aviso" | "maximo" {
  if (total > CAPACIDAD_MAXIMA) return "maximo";
  if (total >= CAPACIDAD_AVISO) return "aviso";
  return "ok";
}

const GRIS = [156, 163, 175]; // gray-400

/** Mezcla un color hex hacia gris (L70: eventos de otros contactos —
 * el usuario los quiere casi apagados para que las reservas del contacto
 * se distingan de un vistazo). Se aplica como backgroundColor/borderColor
 * inline, que FullCalendar pinta por su cuenta — la distinción no depende
 * de que cargue una clase CSS utilitaria. factor 0 = color original,
 * 1 = gris puro. (Historia: factor 0.55 hasta 2026-11-26; 0.25 por L70;
 * 0.75 pedido por el usuario — más apagado aún.) */
export function atenuarColor(hex: string, factor = 0.75): string {
  const n = hex.replace("#", "");
  const canales = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16));
  const mezcla = canales.map((c, i) => Math.round(c + (GRIS[i] - c) * factor));
  return `#${mezcla.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}
