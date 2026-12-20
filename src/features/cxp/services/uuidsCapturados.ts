/**
 * Consulta por lotes de UUID fiscales ya capturados como factura de proveedor.
 *
 * v13.368.0 — El buzón CxP marca los documentos cuyo CFDI ya existe para no
 * dejar que el contador llene un formulario que la base de datos va a rechazar.
 */
import { supabase } from "@/integrations/supabase/client";
import { normalizarUuidFiscal } from "@/lib/domain/uuidFiscal";
import { fetchInChunks } from "@/lib/supabase/chunkedIn";

export interface FacturaPorUuid {
  id: string;
  folio_interno: string | null;
  /**
   * v13.501.0 — El estado importa: si la factura previa está **Cancelada**, el
   * documento del buzón no está "ya capturado", queda atorado. La UI muestra un
   * aviso distinto para que el usuario sepa que debe retirarlo.
   */
  estado: string | null;
}

/** Mapa `UUID normalizado -> factura viva`. Propaga errores de lectura. */
export async function buscarFacturasPorUuidsFiscales(
  uuids: ReadonlyArray<string | null | undefined>,
): Promise<Map<string, FacturaPorUuid>> {
  const lista = Array.from(
    new Set(uuids.map(normalizarUuidFiscal).filter((u): u is string => u !== null)),
  );
  const mapa = new Map<string, FacturaPorUuid>();
  if (lista.length === 0) return mapa;

  const data = await fetchInChunks(lista, async (lote) => {
    const { data: rows, error } = await supabase
      .from("proveedor_facturas")
      .select("id, folio_interno, estado, uuid_fiscal")
      .in("uuid_fiscal", lote)
      .is("deleted_at", null);
    if (error) throw error;
    return rows ?? [];
  });

  for (const row of data) {
    const key = normalizarUuidFiscal(row.uuid_fiscal);
    if (!key) continue;
    const prev = mapa.get(key);
    const nuevaEstado = row.estado ?? null;
    if (!prev || (prev.estado === "Cancelada" && nuevaEstado !== "Cancelada")) {
      mapa.set(key, {
        id: row.id,
        folio_interno: row.folio_interno,
        estado: nuevaEstado,
      });
    }
  }
  return mapa;
}
