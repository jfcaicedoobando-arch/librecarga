/** Lectura completa de los vínculos que sustentan la facturación por costo. */
import { supabase } from "@/integrations/supabase/client";
import { chunkIds } from "@/lib/supabase/chunkedIn";
import { leerTodasLasPaginas } from "@/lib/supabase/paginado";
import { CAP_LOTES_DURO } from "@/constants/queryCaps";
import { ResultadoTruncadoError } from "@/lib/supabase/assertNotTruncated";
import type { PFCRow } from "./reconciliacionCostos.tipos";

/** RLS permanece activa y los IDs provienen de los costos visibles del reporte. */
export async function fetchVinculosReconciliacion(
  conceptoIds: string[],
  organizationId?: string | null,
): Promise<PFCRow[]> {
  const rows: PFCRow[] = [];
  for (const ids of chunkIds(conceptoIds)) {
    const lote = await leerTodasLasPaginas("embarques.vinculosReconciliacion", (ini, fin) => {
      let query = supabase.from("proveedor_facturas_conceptos")
        .select("monto, cantidad, concepto_costo_id, descripcion, proveedor_facturas!proveedor_facturas_conceptos_proveedor_factura_id_fkey(id, folio_interno, folio_proveedor, fecha_emision, fecha_vencimiento, estado, estado_aprobacion, moneda, tipo_cambio_usd, deleted_at)")
        .in("concepto_costo_id", ids);
      if (organizationId) query = query.eq("organization_id", organizationId);
      return query.order("id").range(ini, fin);
    });
    // SAFE-CAST: el select explícito corresponde a PFCRow.
    rows.push(...lote as unknown as PFCRow[]);
    if (rows.length >= CAP_LOTES_DURO) {
      throw new ResultadoTruncadoError("embarques.vinculosReconciliacion", CAP_LOTES_DURO);
    }
  }
  return rows;
}

export interface FacturaCabeceraRow {
  id: string;
  proveedor_id: string | null;
  proveedor_nombre: string | null;
  folio_interno: string | null;
  folio_proveedor: string;
  fecha_emision: string | null;
  fecha_vencimiento: string | null;
  estado: string | null;
  estado_aprobacion: string | null;
  moneda: string | null;
  subtotal: number | string | null;
  deleted_at: string | null;
}

/**
 * Facturas vigentes ligadas por cabecera (`embarque_id`) sin asignación a
 * `conceptos_costo` (misma regla fallback de `pnl_financiero_embarque`).
 */
export async function fetchFacturasCabeceraEmbarque(
  embarqueId: string,
): Promise<FacturaCabeceraRow[]> {
  const rows = await leerTodasLasPaginas("embarques.facturasCabeceraReconciliacion", (ini, fin) =>
    supabase
      .from("proveedor_facturas")
      .select("id, proveedor_id, proveedor_nombre, folio_interno, folio_proveedor, fecha_emision, fecha_vencimiento, estado, estado_aprobacion, moneda, subtotal, deleted_at")
      .eq("embarque_id", embarqueId)
      .is("deleted_at", null)
      .not("estado", "in", '("Borrador","Cancelada")')
      .neq("estado_aprobacion", "rechazada")
      .order("id")
      .range(ini, fin),
  );
  // SAFE-CAST: select explícito corresponde a FacturaCabeceraRow.
  return rows as unknown as FacturaCabeceraRow[];
}

export async function fetchIdsFacturasConAsignacion(
  facturaIds: string[],
): Promise<Set<string>> {
  const asignadas = new Set<string>();
  for (const lote of chunkIds(facturaIds)) {
    const rows = await leerTodasLasPaginas("embarques.facturasConAsignacion", (ini, fin) =>
      supabase
        .from("proveedor_facturas_conceptos")
        .select("proveedor_factura_id, monto, concepto_costo_id, conceptos_costo!proveedor_facturas_conceptos_concepto_costo_id_fkey(deleted_at, origen)")
        .in("proveedor_factura_id", lote)
        .not("concepto_costo_id", "is", null)
        .order("id")
        .range(ini, fin),
    );
    // SAFE-CAST: el select explícito corresponde al shape de asignación de facturas.
    const items = rows as unknown as Array<{
      proveedor_factura_id: string;
      monto: number | string;
      conceptos_costo: { deleted_at: string | null; origen: string | null } | null;
    }>;
    for (const r of items) {
      if (
        Number(r.monto) > 0 &&
        r.conceptos_costo &&
        !r.conceptos_costo.deleted_at &&
        r.conceptos_costo.origen !== "ajuste_factura_proveedor"
      ) {
        asignadas.add(r.proveedor_factura_id);
      }
    }
  }
  return asignadas;
}

export interface SaldoFacturaReconciliacion {
  pagado: number;
  notas_credito: number;
  saldo: number;
}

export async function fetchSaldosFacturasReconciliacion(
  facturaIds: string[],
): Promise<Map<string, SaldoFacturaReconciliacion>> {
  const mapa = new Map<string, SaldoFacturaReconciliacion>();
  const unicos = [...new Set(facturaIds.filter(Boolean))];
  for (const lote of chunkIds(unicos)) {
    const { data, error } = await supabase
      .from("v_proveedor_facturas_saldo")
      .select("proveedor_factura_id, pagado, notas_credito_aplicadas, saldo")
      .in("proveedor_factura_id", lote);
    if (error) throw error;
    for (const r of data ?? []) {
      if (!r.proveedor_factura_id) continue;
      mapa.set(r.proveedor_factura_id, {
        pagado: Number(r.pagado ?? 0) || 0,
        notas_credito: Number(r.notas_credito_aplicadas ?? 0) || 0,
        saldo: Number(r.saldo ?? 0) || 0,
      });
    }
  }
  return mapa;
}
