/**
 * Servicio del libro maestro de pagos.
 * Lee la RPC `libro_pagos`, que une cobros de clientes, pagos a proveedores y
 * anticipos vigentes del periodo, ya acotados a la organización del usuario.
 */
import { filasDeRegistros, registroOpcional } from "@/lib/domain/registros";
import { datosPago, str, tipoPago } from "./pagoEncabezado";
import { supabase } from "@/integrations/supabase/client";
import type { LibroPagos, PagoLibro } from "@/features/tesoreria/domain/libroPagos";

export type { LibroPagos } from "@/features/tesoreria/domain/libroPagos";

function mapPago(row: Record<string, unknown>): PagoLibro {
  return {
    id: String(row.id),
    tipo: tipoPago(row.tipo),
    fecha: String(row.fecha ?? ""),
    contraparte: str(row.contraparte),
    contraparte_id: str(row.contraparte_id),
    documento_id: str(row.documento_id),
    documento_folio: str(row.documento_folio),
    ...datosPago(row),
    es_anticipo_aplicado: row.es_anticipo_aplicado === true,
    lote_id: str(row.lote_id),
    conciliado: row.conciliado === true,
    movimiento_id: str(row.movimiento_id),
    created_at: str(row.created_at),
  };
}

export async function fetchLibroPagos(
  desde: string,
  hasta: string,
  organizationId?: string | null,
): Promise<LibroPagos> {
  const { data, error } = await supabase.rpc("libro_pagos", {
    p_desde: desde,
    p_hasta: hasta,
    p_org: organizationId ?? undefined,
  });
  if (error) throw error;
  const raw = registroOpcional(data) ?? {};
  const filas = filasDeRegistros(raw.pagos);
  return {
    desde: String(raw.desde ?? desde),
    hasta: String(raw.hasta ?? hasta),
    pagos: filas.map(mapPago),
  };
}
