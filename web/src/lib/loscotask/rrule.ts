/**
 * Soporte mínimo de RRULE de iCalendar para la planilla (S27/S28).
 * Funciones puras y deterministas: la fecha se calcula con días UTC desde
 * epoch para no depender de la zona horaria ni del horario de verano.
 */

export type Frecuencia = "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";

export interface ReglaFrecuencia {
  freq: Frecuencia;
  interval: number;
  byday: string[];
  bymonthday: number[] | null;
  dtstart: string | null;
}

const ERA = "1970-01-01";
const DIA_MS = 24 * 60 * 60 * 1000;
const BYDAY_VALIDOS = new Set(["MO", "TU", "WE", "TH", "FR", "SA", "SU"]);
const FRECUENCIAS = new Set<Frecuencia>([
  "DAILY",
  "WEEKLY",
  "MONTHLY",
  "YEARLY",
]);

function diaEpoch(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const anio = Number(m[1]);
  const mes = Number(m[2]);
  const dia = Number(m[3]);
  const ms = Date.UTC(anio, mes - 1, dia);
  const fecha = new Date(ms);
  if (
    fecha.getUTCFullYear() !== anio ||
    fecha.getUTCMonth() !== mes - 1 ||
    fecha.getUTCDate() !== dia
  ) {
    return null;
  }
  return Math.floor(ms / DIA_MS);
}

function fechaDeEpoch(dia: number): Date {
  return new Date(dia * DIA_MS);
}

function desdeEpoch(iso: string): number | null {
  const d = diaEpoch(iso);
  return d === null ? null : d;
}

function moduloPositivo(n: number, m: number): number {
  return ((n % m) + m) % m;
}

/** Lunes = inicio de semana, para alinear INTERVAL en reglas semanales. */
function inicioSemana(dia: number): number {
  const dow = (fechaDeEpoch(dia).getUTCDay() + 6) % 7;
  return dia - dow;
}

const REGLA_DIARIA: ReglaFrecuencia = {
  freq: "DAILY",
  interval: 1,
  byday: [],
  bymonthday: null,
  dtstart: null,
};

export function parseFrecuencia(
  rrule: string | null | undefined,
): ReglaFrecuencia {
  if (!rrule) return { ...REGLA_DIARIA };
  try {
    let texto = String(rrule).trim();
    if (/^RRULE:/i.test(texto)) texto = texto.slice(6);
    const partes = new Map<string, string>();
    for (const token of texto.split(";")) {
      const i = token.indexOf("=");
      if (i < 0) continue;
      const clave = token.slice(0, i).trim().toUpperCase();
      const valor = token.slice(i + 1).trim();
      if (clave) partes.set(clave, valor);
    }

    const freqRaw = (partes.get("FREQ") ?? "").toUpperCase() as Frecuencia;
    if (!FRECUENCIAS.has(freqRaw)) return { ...REGLA_DIARIA };

    const intervalRaw = Number.parseInt(partes.get("INTERVAL") ?? "1", 10);
    const interval =
      Number.isFinite(intervalRaw) && intervalRaw > 0 ? intervalRaw : 1;

    const bydayRaw = partes.get("BYDAY");
    const byday = bydayRaw
      ? bydayRaw
          .split(",")
          .map((s) => s.trim().toUpperCase())
          .filter((s) => BYDAY_VALIDOS.has(s))
      : [];

    let bymonthday: number[] | null = null;
    const bmdRaw = partes.get("BYMONTHDAY");
    if (bmdRaw) {
      const valores = bmdRaw
        .split(",")
        .map((s) => Number.parseInt(s.trim(), 10))
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 31);
      bymonthday = valores.length > 0 ? valores : null;
    }

    const dtRawOriginal = partes.get("DTSTART");
    const dtCandidato = dtRawOriginal
      ? dtRawOriginal.slice(0, 10)
      : null;
    const dtstart =
      dtCandidato && desdeEpoch(dtCandidato) !== null ? dtCandidato : null;

    return { freq: freqRaw, interval, byday, bymonthday, dtstart };
  } catch {
    return { ...REGLA_DIARIA };
  }
}

export function ocurre(
  rrule: string | null | undefined,
  isoDay: string,
): boolean {
  const regla = parseFrecuencia(rrule);
  const dia = diaEpoch(isoDay);
  if (dia === null) return false;

  const fecha = fechaDeEpoch(dia);
  const anio = fecha.getUTCFullYear();
  const mes = fecha.getUTCMonth() + 1;
  const diaMes = fecha.getUTCDate();
  const codigosDia = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
  const codigoDia = codigosDia[fecha.getUTCDay()];

  if (regla.freq === "DAILY") {
    if (regla.interval <= 1) return true;
    const base = desdeEpoch(regla.dtstart ?? ERA);
    if (base === null) return true;
    const diff = dia - base;
    return moduloPositivo(diff, regla.interval) === 0;
  }

  if (regla.freq === "WEEKLY") {
    const baseIso = regla.dtstart ?? ERA;
    const base = desdeEpoch(baseIso);
    if (base === null) return false;
    const dias =
      regla.byday.length > 0
        ? regla.byday
        : [codigosDia[fechaDeEpoch(base).getUTCDay()]];
    if (!dias.includes(codigoDia)) return false;
    if (regla.interval <= 1) return true;
    const diffSemanas =
      (inicioSemana(dia) - inicioSemana(base)) / 7;
    return moduloPositivo(diffSemanas, regla.interval) === 0;
  }

  if (regla.freq === "MONTHLY") {
    const baseIso = regla.dtstart ?? ERA;
    const base = desdeEpoch(baseIso);
    if (base === null) return false;
    const baseFecha = fechaDeEpoch(base);
    const diasMes =
      regla.bymonthday && regla.bymonthday.length > 0
        ? regla.bymonthday
        : [baseFecha.getUTCDate()];
    if (!diasMes.includes(diaMes)) return false;
    if (regla.interval <= 1) return true;
    const diffMeses =
      (anio - baseFecha.getUTCFullYear()) * 12 +
      (mes - (baseFecha.getUTCMonth() + 1));
    return moduloPositivo(diffMeses, regla.interval) === 0;
  }

  if (regla.freq === "YEARLY") {
    if (!regla.dtstart) return false;
    const base = desdeEpoch(regla.dtstart);
    if (base === null) return false;
    const baseFecha = fechaDeEpoch(base);
    return (
      mes === baseFecha.getUTCMonth() + 1 &&
      diaMes === baseFecha.getUTCDate()
    );
  }

  return true;
}
