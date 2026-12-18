/**
 * Espejo en pantalla de los obligatorios de `crm_enviar_solicitud_pricing`
 * (la base decide). Opcionales: notas, delivery, fecha tentativa y adjuntos.
 */
import { errorPesoSolicitud } from "@/lib/medidas/pesoSolicitud";
import { faltantesAlmacenaje, type SolicitudPricingRow } from "./tiposPricing";
import { faltantesCargaDetalle, requiereSubmodalidad } from "./modoPricing";
import { faltantesTerrestre } from "./terrestrePricing";

type Datos = Partial<Pick<SolicitudPricingRow,
  | "incluye_almacenaje" | "almacenaje_fecha_ingreso" | "almacenaje_fecha_salida" | "almacenaje_cantidad"
  | "solicitante_id" | "fecha" | "cliente" | "servicio" | "submodalidad" | "tipo_operacion" | "incoterm" | "sector_economico" | "imo"
  | "commodity" | "tipo_carga" | "cantidad" | "estibable" | "peso" | "unidad_medida" | "dimensiones"
  | "origen" | "pol" | "destino" | "pod" | "volumen_cbm" | "imo_clase" | "imo_un" | "tipo_unidad" | "tarimas">>;

const SOLO_TRANSPORTE = new Set<keyof Datos>(["tipo_operacion", "incoterm", "origen", "pol", "destino", "pod"]);
const OBLIGATORIOS: Array<[keyof Datos, string]> = [
  ["solicitante_id", "Solicitante"], ["fecha", "Fecha"], ["cliente", "Cliente"], ["servicio", "Modo de transporte"],
  ["tipo_operacion", "Tipo de operación"], ["incoterm", "Incoterm"], ["sector_economico", "Sector económico"],
  ["imo", "IMO"], ["commodity", "Mercancía"], ["tipo_carga", "Tipo de contenedor"], ["cantidad", "Cantidad"],
  ["estibable", "Estibable"], ["peso", "Peso"], ["unidad_medida", "Unidad de medida"], ["dimensiones", "Dimensiones"],
  ["origen", "País de origen"], ["pol", "Puerto de origen"], ["destino", "País de destino"], ["pod", "Puerto de destino"],
];

export function camposFaltantesSolicitud(d: Datos): string[] {
  const errorPeso = errorPesoSolicitud(d.peso);
  return OBLIGATORIOS.filter(([k]) => {
    if (d.servicio === "Almacenaje" && SOLO_TRANSPORTE.has(k)) return false;
    if (k === "tipo_carga" && d.submodalidad !== "FCL" && d.submodalidad !== "Arrastre") return false;
    if ((k === "estibable" || k === "dimensiones") && d.submodalidad === "FCL") return false;
    const v = d[k];
    return v == null || (typeof v === "string" && v.trim() === "");
  }).map(([k, etiqueta]) => (d.servicio === "Terrestre" && (k === "pol" || k === "pod")
    ? (k === "pol" ? "Ciudad de origen" : "Ciudad de destino") : etiqueta))
    .concat(requiereSubmodalidad(d.servicio) && !d.submodalidad ? ["Submodalidad"] : [])
    .concat(errorPeso ? [errorPeso] : [])
    .concat(faltantesCargaDetalle(d))
    .concat(faltantesTerrestre(d), faltantesAlmacenaje(d));
}
