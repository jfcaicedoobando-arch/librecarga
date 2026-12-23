/**
 * Catálogos y tipos de la Solicitud a Pricing (CRM Fase 5).
 * Los valores deben coincidir con los CHECK de `crm_solicitudes_pricing`
 * y `crm_pricing_opciones`.
 */
import { AYUDA_PESO, errorPesoSolicitud } from "@/lib/medidas/pesoSolicitud";
import type { Database } from "@/integrations/supabase/types";
import type { OportunidadPricing } from "./oportunidadCotizable";

export type SolicitudPricingRow = Omit<
  Database["public"]["Tables"]["crm_solicitudes_pricing"]["Row"],
  | "estado_bandeja_pricing" | "incluye_almacenaje" | "almacenaje_fecha_ingreso"
  | "almacenaje_fecha_salida" | "almacenaje_notas" | "almacenaje_cantidad"
> & {
  // Campos calculados o agregados después de los fixtures históricos.
  estado_bandeja_pricing?: string | null;
  incluye_almacenaje?: boolean;
  almacenaje_fecha_ingreso?: string | null;
  almacenaje_fecha_salida?: string | null;
  almacenaje_notas?: string | null;
  almacenaje_cantidad?: number | null;
  cotizacion_finalizada?: { id: string; folio: string };
  oportunidad?: OportunidadPricing | null;
};
export type SolicitudPricingInsert = Database["public"]["Tables"]["crm_solicitudes_pricing"]["Insert"];
export type OpcionPricingRow = Database["public"]["Tables"]["crm_pricing_opciones"]["Row"];
export type OpcionPricingInsert = Database["public"]["Tables"]["crm_pricing_opciones"]["Insert"];

export const SERVICIOS_PRICING = ["Marítimo", "Terrestre", "Aéreo", "Almacenaje"] as const;
export const INCOTERMS_PRICING = ["EXW", "FAS", "FCA", "FOB", "CFR", "CIF", "CPT", "CIP", "DAP", "DDP", "DPU"] as const;
export const MONEDAS_PRICING = ["USD", "MXN", "EUR"] as const;
export const UNIDADES_MEDIDA_PRICING = [
  { value: "kg", label: "Kilogramos (kg)" },
  { value: "lb", label: "Libras (lb)" },
  { value: "t", label: "Toneladas (t)" },
  { value: "g", label: "Gramos (g)" },
] as const;
/** Captura nueva: sin gramos (los registros históricos en "g" siguen mostrándose). */
export function unidadesMedidaCaptura(actual?: string | null) {
  return UNIDADES_MEDIDA_PRICING.filter((u) => u.value !== "g" || actual === "g");
}
export type ComplejidadPricing = "baja" | "media" | "alta";

export const ETIQUETA_COMPLEJIDAD: Record<ComplejidadPricing, string> = {
  baja: "Cotización estándar (sin contador)",
  media: "Nueva ruta/agente/Incoterm",
  alta: "Especial, proyecto o multimodal",
};
export const ETIQUETA_TIPO_SOLICITUD: Record<string, string> = {
  nuevas_tarifas: "Nuevas tarifas con otros agentes", nueva_ruta: "Nueva ruta sin agentes identificados",
};
export const ETIQUETA_ESTADO_PRICING: Record<string, string> = {
  borrador: "Borrador", enviada: "Enviada", asignada: "Asignada", en_proceso: "En proceso",
  info_requerida: "Información requerida", respondida: "Respondida", cotizada: "Cotizada", sin_opcion: "Sin opción", cancelada: "Cancelada",
};

/** Los 4 cargos que captura Pricing; cada uno con tarifa, moneda y unidad. */
export const CARGOS_PRICING = [
  { clave: "of", etiqueta: "Flete (OF)" },
  { clave: "origen", etiqueta: "Cargos en origen" },
  { clave: "recoleccion", etiqueta: "Recolección" },
  { clave: "otros", etiqueta: "Otros" },
] as const;
export type ClaveCargo = (typeof CARGOS_PRICING)[number]["clave"];

/** Campos editables de una opción (sin llaves ni auditoría). */
export type OpcionPricingForm = Omit<
  OpcionPricingInsert,
  "id" | "organization_id" | "solicitud_id" | "created_at" | "updated_at" | "created_by"
>;

export const OPCION_VACIA: OpcionPricingForm = {
  agente: "", naviera_id: null, carta_garantia: null, transito: "", ruta: "", tarifa_id: null,
  of_tarifa: null, of_moneda: "USD", of_unidad: "",
  origen_tarifa: null, origen_moneda: "USD", origen_unidad: "",
  recoleccion_tarifa: null, recoleccion_moneda: "MXN", recoleccion_unidad: "",
  otros_concepto: "", otros_tarifa: null, otros_moneda: "USD", otros_unidad: "",
};

/** Mensajes en español para los códigos LC_PRICING_* de la base. */
export function mensajeErrorPricing(err: unknown): string {
  const msg = err instanceof Error ? err.message : String((err as { message?: string })?.message ?? "");
  const mapa: Record<string, string> = {
    LC_PRICING_PESO_INVALIDO: AYUDA_PESO,
    LC_PRICING_SOLO_GERENTE_OPS: "Solo el gerente de operaciones o un administrador puede hacer este cambio.",
    LC_PRICING_MOTIVO_REQUERIDO: "Escribe una justificación de al menos 10 caracteres.",
    LC_PRICING_PLAZO_NO_AMPLIABLE: "Solo se amplía el plazo de solicitudes especiales enviadas.",
    LC_PRICING_PLAZO_FUERA_DE_TIEMPO: "Ya pasaron las 8 horas para ampliar el plazo.",
    LC_PRICING_HORAS_INVALIDAS: "El nuevo plazo debe ser mayor a 48 h y hasta 720 h hábiles.",
    LC_PRICING_SIN_OPCIONES: "Agrega al menos una opción antes de responder.",
    LC_PRICING_SIN_PERMISO: "Solo Pricing o el solicitante pueden hacer esto.",
    LC_PRICING_NO_EDITABLE: "La solicitud ya no acepta cambios en opciones.",
    LC_PRICING_ESTADO_INVALIDO: "La solicitud ya cambió de estado. Recarga la página.",
    LC_PRICING_NO_ES_EJECUTIVO: "Esa persona no es ejecutivo de Pricing en esta empresa.",
    LC_PRICING_INCOTERM_MODO: "FAS, FOB, CFR y CIF sólo aplican a transporte marítimo.",
    LC_PRICING_SOLICITANTE_INVALIDO: "El solicitante no pertenece a la empresa.",
  };
  const faltan = /LC_PRICING_INCOMPLETA:\s*(.+)/.exec(msg);
  if (faltan) return `Faltan campos obligatorios: ${faltan[1]}.`;
  if (msg.includes("LC_PRICING_INCOMPLETA")) return "Faltan campos obligatorios.";
  const clave = Object.keys(mapa).find((k) => msg.includes(k));
  return clave ? mapa[clave] : "No se pudo completar la acción.";
}

/** Convierte texto de input numérico a número o null (sin NaN). */
export function aNumero(v: string): number | null {
  if (v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

type DatosMinimosSolicitud = Pick<SolicitudPricingInsert,
  "servicio" | "origen" | "pol" | "destino" | "pod" | "peso" | "incluye_almacenaje"
  | "almacenaje_fecha_ingreso" | "almacenaje_fecha_salida" | "almacenaje_cantidad">;

/** Datos de almacenaje que se piden en la revisión del borrador y en el envío final. */
export function faltantesAlmacenaje(d: Partial<DatosMinimosSolicitud>): string[] {
  if (d.servicio !== "Almacenaje" && !d.incluye_almacenaje) return [];
  const faltantes: string[] = [];
  if (!d.almacenaje_fecha_ingreso) faltantes.push("ingreso estimado al almacén");
  if (!d.almacenaje_fecha_salida) faltantes.push("salida estimada del almacén");
  if (!(Number(d.almacenaje_cantidad) > 0)) faltantes.push("cantidad para almacenaje");
  return faltantes;
}

/** Datos mínimos para revisar el tarifario antes del envío. */
export function camposFaltantesSolicitud(d: DatosMinimosSolicitud): string[] {
  const faltantes: string[] = [];
  if (!d.servicio) faltantes.push("servicio");
  if (d.servicio !== "Almacenaje") {
    if (!(d.origen?.trim() || d.pol?.trim())) faltantes.push("origen (país o puerto)");
    if (!(d.destino?.trim() || d.pod?.trim())) faltantes.push("destino (país o puerto)");
  }
  faltantes.push(...faltantesAlmacenaje(d));
  const errorPeso = errorPesoSolicitud(d.peso);
  if (errorPeso) faltantes.push(errorPeso);
  return faltantes;
}

export function solicitudCompleta(d: DatosMinimosSolicitud): boolean {
  return camposFaltantesSolicitud(d).length === 0;
}
