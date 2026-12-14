/**
 * Servicio Tesorería — flujo proyectado. Solo carga fuentes propias
 * (liquidaciones de comisión). Cobranza/CxP/cuentas se inyectan por el
 * caller (hook `useFlujoProyectado`). Auditoría Paso 4, v12.95.11.
 *
 * v13.300.36 — filtra `liquidaciones_comision` por `organization_id`.
 * Nota: `liquidaciones_comision` no tiene columna `deleted_at`; el
 * filtro funcional equivalente es `fecha_pago IS NULL` (pendientes).
 */
import { supabase } from "@/integrations/supabase/client";
import { leerTodasLasPaginas } from "@/lib/supabase/paginado";
import { CAP_POSTGREST } from "@/constants/queryCaps";
import {
  calcularFlujoProyectado,
  type CobranzaRow,
  type CxpRow,
  type FlujoProyectado,
  type LiquidacionRow,
  type ResumenCuenta,
} from "@/features/tesoreria/domain";

export type {
  DetalleFlujo,
  SemanaFlujo,
  FlujoProyectado,
} from "@/features/tesoreria/domain";

/**
 * N6 (v13.823.390): antes se pedía UNA página con `.limit(CAP_LISTA)` y el
 * resultado se sumaba como si fuera el total. Con más liquidaciones pendientes
 * que el tope, el flujo proyectado subestimaba egresos en silencio. Ahora se
 * leen TODAS las páginas (`leerTodasLasPaginas` falla visible si se alcanza el
 * tope duro) porque sobre estas filas se calcula dinero.
 */
export async function fetchLiquidacionesPendientes(
  organizationId?: string | null,
): Promise<LiquidacionRow[]> {
  return leerTodasLasPaginas<LiquidacionRow>(
    "tesoreria.liquidacionesPendientes",
    (desde, hasta) => {
      let q = supabase
        .from("liquidaciones_comision")
        .select("id, vendedora_id, periodo, total_mxn, fecha_pago, created_at")
        .is("deleted_at", null)
        .is("fecha_pago", null)
        // A-8 (re-fix v15): una liquidación cancelada ya no es una salida de
        // dinero proyectada; sin este filtro el flujo mostraba pagos que nunca
        // ocurrirán.
        .neq("estado", "Cancelada");
      if (organizationId) q = q.eq("organization_id", organizationId);
      return q.order("id", { ascending: true }).range(desde, hasta);
    },
    { lote: CAP_POSTGREST },
  );
}


export async function fetchFlujoProyectado(args: {
  cuentas: ResumenCuenta[];
  cobranza: CobranzaRow[];
  cxp: CxpRow[];
  dias?: number;
  organizationId?: string | null;
  tipoCambioUsd?: number;
  tipoCambioEur?: number;
  tipoCambioFecha?: string | null;
}): Promise<FlujoProyectado> {
  const liquidaciones = await fetchLiquidacionesPendientes(args.organizationId);
  return calcularFlujoProyectado({
    cuentas: args.cuentas,
    cobranza: args.cobranza,
    cxp: args.cxp,
    liquidaciones,
    dias: args.dias ?? 90,
    tipoCambioUsd: args.tipoCambioUsd,
    tipoCambioEur: args.tipoCambioEur,
    tipoCambioFecha: args.tipoCambioFecha,
  });
}
