/** Tipos de la API de LoscoTask (app/tareas.py) tal como los consume el SPA. */

export interface ApiTarea {
  id: number;
  area_id: number;
  nombre: string;
  resp: string | null;
  orden: number;
  rrule: string | null;
  /** S30: archivada = fuera de uso; se ve sólo en modo edición. */
  archivada: boolean;
  /** false = tiene eventos de cumplimiento: el DELETE daría 409. */
  eliminable: boolean;
}

export interface ApiArea {
  id: number;
  nombre: string;
  color: string | null;
  orden: number;
  tareas: ApiTarea[];
}

export interface ApiPersona {
  id: number;
  nombre: string;
}

export interface ApiCheck {
  tarea_id: number;
  fecha: string;
  hecho: boolean;
  actualizado_por?: string;
}

/** Extrae el mensaje legible de una respuesta de error de FastAPI. */
export function detalleError(data: unknown, status: number): string {
  if (data && typeof data === "object" && "detail" in data) {
    const detail = (data as { detail: unknown }).detail;
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail)) {
      const partes = detail
        .map((item) => {
          if (!item || typeof item !== "object") return "";
          const { loc, msg } = item as { loc?: unknown; msg?: unknown };
          const campo = Array.isArray(loc)
            ? loc.filter((p) => p !== "body").join(".")
            : "";
          const texto = typeof msg === "string" ? msg : "";
          return campo && texto ? `${campo}: ${texto}` : texto;
        })
        .filter(Boolean);
      if (partes.length > 0) return partes.join(" · ");
    }
  }
  return `Error (${status})`;
}
