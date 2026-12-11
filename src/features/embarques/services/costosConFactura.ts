/**
 * Devuelve el conjunto de `concepto_costo.id` (del embarque dado) que ya tienen
 * al menos una factura de proveedor VIVA vinculada en
 * `proveedor_facturas_conceptos` (se ignoran las borradas y las Canceladas).
 *
 * Se usa el patrón de dos pasos (sin embed `!inner`) porque la FK física entre
 * `proveedor_facturas_conceptos.concepto_costo_id` y `conceptos_costo.id` no
 * está registrada en el schema cache de PostgREST (PGRST200). Mismo patrón que
 * `reconciliacionCostos.ts`.
 */
import { chunkIds } from "@/lib/supabase/chunkedIn";
import { leerTodasLasPaginas } from "@/lib/supabase/paginado";
import { supabase } from "@/integrations/supabase/client";

type PFCEstadoRow = {
  concepto_costo_id: string | null;
  proveedor_facturas: { estado: string | null; deleted_at: string | null } | null;
};

/** v13.505.0 — una factura cancelada o borrada no "cubre" el concepto. */
export function esFacturaViva(f: PFCEstadoRow["proveedor_facturas"]): boolean {
  if (!f) return false;
  if (f.deleted_at) return false;
  return (f.estado ?? "").toLowerCase() !== "cancelada";
}

export async function fetchCostosConFactura(embarqueId: string): Promise<Set<string>> {
  if (!embarqueId) return new Set<string>();

  const cc = await leerTodasLasPaginas("embarques.costosConFactura", (desde, hasta) =>
    supabase.from("conceptos_costo").select("id")
      .eq("embarque_id", embarqueId).is("deleted_at", null)
      .order("id").range(desde, hasta));

  const set = new Set<string>();
  for (const lote of chunkIds(cc.map((fila) => fila.id))) {
    const registros = await leerTodasLasPaginas("embarques.facturasDeCostos", (desde, hasta) =>
      supabase.from("proveedor_facturas_conceptos")
        .select("concepto_costo_id, proveedor_facturas!proveedor_facturas_conceptos_proveedor_factura_id_fkey(estado, deleted_at)")
        .in("concepto_costo_id", lote).order("id").range(desde, hasta));
    // SAFE-CAST: la FK de la factura modela una relación muchos a uno.
    for (const r of registros as unknown as PFCEstadoRow[]) {
      if (r.concepto_costo_id && esFacturaViva(r.proveedor_facturas)) set.add(r.concepto_costo_id);
    }
  }
  return set;
}
