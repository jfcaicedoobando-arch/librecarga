/**
 * Datos para una nueva solicitud copiada de otra (de cualquier estado).
 * No copia folio, estado, reloj, autoría ni la tarifa elegida: la base los asigna.
 */
import type { SolicitudPricingInsert, SolicitudPricingRow } from "./tiposPricing";

export function datosCopiaSolicitud(s: SolicitudPricingRow): SolicitudPricingInsert {
  const {
    cotizacion_finalizada: _cf,
    oportunidad: _op,
    id: _id, folio: _folio, estado: _estado, created_at: _c, updated_at: _u, created_by: _cb,
    deleted_at: _d, enviada_at: _e, vence_at: _v, respondida_at: _r, tarifa_tarifario_id: _t,
    fecha: _f, tipo_solicitud: _ts, complejidad_motivo: _cm, plazo_motivo: _pm,
    asignada_a: _aa, pausada_at: _pa, info_motivo: _im, motivo_sin_opcion: _ms, aviso_80_at: _a8, aviso_vencida_at: _av, ...datos
  } = s;
  return { ...datos, folio: "" };
}
