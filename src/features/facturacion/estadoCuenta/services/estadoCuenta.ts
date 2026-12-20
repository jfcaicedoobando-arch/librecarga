import { tieneSaldoMonetario } from "@/lib/financial/toleranciaPago";
/**
 * Servicio de Estado de Cuenta por cliente.
 *
 * Mismo shape que `fetchCobranza`, pero acepta múltiples `cliente_id`s (para
 * el portal, donde un `client_user` puede estar ligado a varios clientes) y
 * devuelve el detalle desglosado de pagos y notas de crédito por factura,
 * necesario para el modo "fila colapsable con pagos anidados".
 *
 * Los tipos y el mapeo puro viven en `estadoCuentaTypes.ts`.
 */
import { supabase } from "@/integrations/supabase/client";
import { leerTodasLasPaginas } from "@/lib/supabase/paginado";
import {
  KPIS_ESTADO_CUENTA_VACIOS,
  mapFacturaEstadoCuenta,
  type EstadoCuentaFilters,
  type FacturaEstadoCuenta,
  type KpisEstadoCuentaRemotos,
} from "./estadoCuentaTypes";

export type {
  EstatusCobranza,
  FacturaEstadoCuenta,
  EstadoCuentaFilters,
  KpisEstadoCuentaRemotos,
} from "./estadoCuentaTypes";

/**
 * FIX C3c (S6-03): KPIs de adeudo agregados en SQL sobre el universo del
 * cliente (uso interno y portal). El detalle con pagos/NC sigue vía
 * `fetchEstadoCuenta` + guarda anti-truncamiento.
 */
export async function fetchEstadoCuentaKpis(
  filters: EstadoCuentaFilters,
): Promise<KpisEstadoCuentaRemotos> {
  if (!filters.clienteIds.length) return KPIS_ESTADO_CUENTA_VACIOS;
  const { data, error } = await supabase.rpc("estado_cuenta_agregados", {
    p_cliente_ids: filters.clienteIds,
    p_desde: filters.desde ?? undefined,
    p_hasta: filters.hasta ?? undefined,
  });
  if (error) throw error;
  // SAFE-CAST: jsonb con el shape de la migración C3c.
  return (data as unknown as KpisEstadoCuentaRemotos) ?? KPIS_ESTADO_CUENTA_VACIOS;
}

const ESTADOS_ACTIVOS = ["Emitida", "Parcialmente pagada", "Vencida", "Pagada"] as const;

export async function fetchEstadoCuenta(filters: EstadoCuentaFilters): Promise<FacturaEstadoCuenta[]> {
  if (!filters.clienteIds.length) return [];

  const data = await leerTodasLasPaginas("facturacion.fetchEstadoCuenta", (desde, hasta) => {
    let query = supabase
      .from("facturas")
      .select(`
        id, numero, cliente_id, cliente_nombre, expediente,
        moneda, total, tipo_cambio, fecha_emision, fecha_vencimiento, estado,
        pagos_factura(id, fecha_pago, monto, moneda, tipo_cambio, monto_aplicado_factura, forma_pago, referencia, estado_rep, deleted_at),
        factura_notas_credito(id, folio, fecha_emision, monto, moneda, tipo_cambio, estado, deleted_at)
      `)
      .in("cliente_id", filters.clienteIds)
      .in("estado", [...ESTADOS_ACTIVOS])
      .is("deleted_at", null)
      .order("fecha_emision", { ascending: false })
      .order("id", { ascending: true })
      .range(desde, hasta);

    if (filters.desde) query = query.gte("fecha_emision", filters.desde);
    if (filters.hasta) query = query.lte("fecha_emision", filters.hasta);
    if (filters.moneda && filters.moneda !== "todas") query = query.eq("moneda", filters.moneda);
    return query;
  });

  const rows = data.map(mapFacturaEstadoCuenta);

  return filters.soloConSaldo ? rows.filter((r) => tieneSaldoMonetario(r.saldo)) : rows;
}
