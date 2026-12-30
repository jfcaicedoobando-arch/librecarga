/**
 * Servicio del detalle de un pago.
 * Lee la RPC `pago_detalle`, que devuelve el encabezado del pago, el
 * movimiento bancario conciliado y las facturas a las que se aplicó.
 */
import { filasDeRegistros, registroOpcional } from "@/lib/domain/registros";
import { num } from "@/lib/mappers/_helpers";
import { datosPago, str, tipoPago } from "./pagoEncabezado";
import { supabase } from "@/integrations/supabase/client";
import type {
  AplicacionPago,
  MovimientoConciliado,
  PagoDetalle,
  PagoDetalleEncabezado,
  RefPago,
  TipoPagoDetalle,
} from "@/features/tesoreria/domain/pagoDetalle";

/** Sólo el detalle identifica pagos y cobros en lote. */
function tipo(v: unknown): TipoPagoDetalle {
  return v === "lote" || v === "lote_cobro" ? v : tipoPago(v);
}

function mapPago(row: Record<string, unknown>): PagoDetalleEncabezado {
  return {
    id: String(row.id ?? ""),
    tipo: tipo(row.tipo),
    fecha: String(row.fecha ?? ""),
    contraparte: str(row.contraparte),
    contraparte_id: str(row.contraparte_id),
    ...datosPago(row),
    lote_id: str(row.lote_id),
    estado: str(row.estado),
    saldo_disponible: row.saldo_disponible == null ? null : num(row.saldo_disponible),
    created_by: str(row.created_by),
    created_at: str(row.created_at),
  };
}

function mapMovimiento(row: Record<string, unknown>): MovimientoConciliado {
  return {
    id: String(row.id ?? ""),
    fecha: String(row.fecha ?? ""),
    concepto: str(row.concepto),
    referencia: str(row.referencia),
    cargo: num(row.cargo),
    abono: num(row.abono),
    saldo: row.saldo == null ? null : num(row.saldo),
    estado_conciliacion: str(row.estado_conciliacion),
    cuenta_bancaria_id: str(row.cuenta_bancaria_id),
    cuenta_alias: str(row.cuenta_alias),
    cuenta_banco: str(row.cuenta_banco),
    conciliado_por: str(row.conciliado_por),
    conciliado_at: str(row.conciliado_at),
  };
}

function mapAplicacion(row: Record<string, unknown>): AplicacionPago {
  return {
    documento_id: String(row.documento_id ?? ""),
    documento_tipo: row.documento_tipo === "cliente" ? "cliente" : "proveedor",
    folio: str(row.folio),
    folio_proveedor: str(row.folio_proveedor),
    embarque_id: str(row.embarque_id),
    moneda: String(row.moneda ?? "MXN"),
    monto_aplicado: num(row.monto_aplicado),
    total: num(row.total),
    pagado: num(row.pagado),
    notas_credito_aplicadas: num(row.notas_credito_aplicadas),
    fecha_aplicacion: str(row.fecha_aplicacion),
    pago_id: str(row.pago_id),
  };
}

export async function fetchPagoDetalle(ref: RefPago): Promise<PagoDetalle> {
  const { data, error } = await supabase.rpc("pago_detalle", {
    p_tipo: ref.tipo,
    p_id: ref.id,
  });
  if (error) throw error;
  const raw = registroOpcional(data) ?? {};
  const pagoRaw = registroOpcional(raw.pago) ?? {};
  const movRaw = registroOpcional(raw.movimiento);
  const aplicaciones = filasDeRegistros(raw.aplicaciones);
  return {
    tipo: tipo(raw.tipo),
    pago: mapPago(pagoRaw),
    movimiento: movRaw ? mapMovimiento(movRaw) : null,
    aplicaciones: aplicaciones.map(mapAplicacion),
  };
}
