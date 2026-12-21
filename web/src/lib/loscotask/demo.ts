/**
 * Datos de demostración del panel de Tareas (loscotask T3): transcripción
 * fiel de la planilla del prototipo OpenPencil (doc "Losco dashbord",
 * página 1183858798:98, frame "Tareas & Checklists"). El modelo del PRD
 * llega con el backend (T4+); mientras tanto este archivo es la fuente.
 */

export interface TareaDemo {
	/** Identificador estable (clave de los checks persistentes). */
	id: string;
	nombre: string;
	/** Responsable de la tarea (chip Resp.); null = sin asignar. */
	resp: string | null;
	obs: string;
	/** Semilla del prototipo: los primeros `diasHechos` días del período
	 * quedan marcados. El estado real vive en localStorage por usuario. */
	diasHechos: number;
	/** RRULE de iCalendar; null = tarea diaria (S25/S27). */
	rrule: string | null;
	/** S30: archivada = fuera de uso, visible sólo en modo edición. */
	archivada: boolean;
	/** false = tiene historial; en demo siempre se puede eliminar. */
	eliminable: boolean;
}

export interface AreaDemo {
	/** Slug estable (clave del filtro y de la persistencia). */
	id: string;
	nombre: string;
	/** Color de la bullet, tomado del prototipo. Data-driven (como los
	 * colores de estados): nunca va en el markup como clase. */
	color: string;
	tareas: TareaDemo[];
}

const t = (
	id: string,
	nombre: string,
	resp: string | null = null,
	obs = "",
	diasHechos = 0,
	rrule: string | null = null,
	archivada = false,
): TareaDemo => ({ id, nombre, resp, obs, diasHechos, rrule, archivada, eliminable: true });

export const AREAS_DEMO: AreaDemo[] = [
	{
		id: "caja",
		nombre: "Caja",
		color: "#e54666",
		tareas: [
			t("caja-1", "Abrir caja y anotar el cambio", "Cuqui", "", 5),
			t("caja-2", "Verificar fondo inicial con el encargado de salón", "Cuqui", "", 5),
			t("caja-3", "Encender sistema, probar POS y conexión", "Cuqui", "", 5, "FREQ=WEEKLY;BYDAY=FR"),
			t("caja-4", "Verificar que los precios del sistema coincidan con la carta", "Cuqui", "", 5, "FREQ=WEEKLY;BYDAY=SA"),
			t("caja-5", "Confirmar que no queden comandas abiertas del turno anterior", "Cuqui", "", 5, "FREQ=MONTHLY;BYMONTHDAY=1"),
		],
	},
	{
		id: "salon-pb",
		nombre: "Salón PB",
		color: "#0eb39e",
		tareas: [
			t("spb-1", "Confirmar reservas", "Cuqui", "", 1),
			t("spb-2", "Barrer y baldear piso salón", "Cuqui", "", 1),
			t("spb-3", "Limpiar mesas, sillas y sillones", "Cuqui", "", 1),
			t("spb-4", "Limpiar baño PB"),
			t("spb-5", "Reponer papel higiénico PB"),
			t("spb-6", "Reponer jabón y cestos en baño PB"),
			t("spb-7", "Barrer y baldear patio PB"),
			t("spb-8", "Barrer vereda del frente"),
			t("spb-9", "Fajinar cubiertos, saleros y QR"),
			t("spb-10", "Doblar servilletas"),
			t("spb-11", "Armar servilleteros y reponer servilletas en mesas"),
			t("spb-12", "Limpiar vidrios y ventanas"),
			t("spb-13", "Lustrar superficies empolvadas"),
			t("spb-14", "Armar mesas de reservas PB"),
			t("spb-15", "Revisar estabilidad de mesas y sillas; anotar las dañadas", null, "", 0, "FREQ=WEEKLY;BYDAY=SA"),
			t("spb-16", "Controlar depósito PB y circulación despejada", null, "", 0, "FREQ=WEEKLY;BYDAY=SA"),
		],
	},
	{
		id: "salon-pa",
		nombre: "Salón PA",
		color: "#7eb6ff",
		tareas: [
			t("spa-1", "Limpiar mesas y sillas PA"),
			t("spa-2", "Barrer y baldear terraza y salón PA"),
			t("spa-3", "Limpiar baños PA (lavar el trapo)"),
			t("spa-4", "Reponer papel higiénico PA"),
			t("spa-5", "Reponer jabón y cestos en baño PA"),
			t("spa-6", "Armar mesas de reservas PA"),
		],
	},
	{
		id: "ambiente",
		nombre: "Ambiente",
		color: "#ffd60a",
		tareas: [
			t("amb-1", "Encender televisores", "Cuqui", "", 4),
			t("amb-2", "Bajar luces", "Cuqui", "", 4),
			t("amb-3", "Encender aire acondicionado y vaciar su depósito de agua (repetir cada hora)", "Cuqui", "", 4),
			t("amb-4", "Revisar iluminación y música", "Cuqui", "", 4),
			t("amb-5", "Handies: verificar carga y funcionamiento"),
			t("amb-6", "Revisar bandejas limpias"),
		],
	},
	{
		id: "barra",
		nombre: "Barra",
		color: "#2781f6",
		tareas: [
			t("bar-1", "Revisar observaciones del turno anterior y limpieza de barra"),
			t("bar-2", "Control de stock de bebidas críticas: agua, gaseosas, cerveza lata y tirada, destilados"),
			t("bar-3", "Cerveza tirada: nivel de barril, barril de reemplazo, grifos, pérdidas y espuma"),
			t("bar-4", "Hielo: verificar reserva y limpieza del almacenamiento"),
			t("bar-5", "Mise en place: frutas, menta, jugos, almíbar"),
			t("bar-6", "Cristalería: cantidad, limpieza, retirar piezas rotas"),
			t("bar-7", "Heladeras y freezers: puertas, temperatura, vencimientos"),
			t("bar-8", "Botellas abiertas correctamente cerradas y rotuladas"),
			t("bar-9", "Utensilios en su lugar: jiggers, cocteleras, coladores, pinzas, tablas"),
		],
	},
];

/** 5 + 16 + 6 + 6 + 9 = 42 tareas del prototipo. */
export const TOTAL_TAREAS_DEMO = AREAS_DEMO.reduce((n, a) => n + a.tareas.length, 0);

/** Paleta del prototipo para áreas sin color (rotativa por posición). */
export const PALETA_AREAS = [
	"#e54666",
	"#0eb39e",
	"#7eb6ff",
	"#ffd60a",
	"#2781f6",
];
