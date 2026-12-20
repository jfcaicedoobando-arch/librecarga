/**
 * Queries de facturación del Portal del Cliente.
 * Extraído de `queries.ts` para mantener ambos archivos bajo 200 líneas.
 */
import { estadoConSaldoPortal } from "../domain/portalFacturaSaldo";
import { fetchInChunks } from "@/lib/supabase/chunkedIn";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabase/response";
import {
  PORTAL_FACTURA_LIST_COLUMNS,
  PORTAL_FACTURA_DETAIL_COLUMNS,
  PORTAL_PAGO_FACTURA_COLUMNS,
  PORTAL_NOTA_CREDITO_COLUMNS,
} from "./columns";
import { FACTURA_ESTADOS_VIVOS, NC_CLIENTE_ESTADOS_VIGENTES } from "@/lib/domain/estadosFactura";
import { TAMANO_PAGINA_FACTURAS, PORTAL_RELATED_MAX } from "./limits";
import { ilikePattern, orIlike } from "@/lib/search/ilike";

async function estadosPagadas(ids: string[]) {
  const filas = await fetchInChunks(ids, async (lote) => {
    const { data, error } = await supabase.rpc("portal_saldos_facturas_pagadas", { p_factura_ids: lote });
    if (error) throw error;
    if (!data || data.length !== lote.length) throw new Error("Las facturas cambiaron. Actualiza el listado.");
    return data;
  });
  const resultado = new Map<string, string>();
  for (const fila of filas) {
    if (fila.saldo == null || !Number.isFinite(Number(fila.saldo))) throw new Error("Saldo de factura no disponible.");
    const estado = estadoConSaldoPortal("Pagada", {
      saldo: fila.saldo, pagado: fila.pagado, notasCredito: fila.notas_credito, liquidada: fila.saldo <= 0.005,
    });
    if (estado) resultado.set(fila.factura_id, estado);
  }
  return resultado;
}

export type CursorFactura = { fecha_emision: string; id: string };

export async function fetchPortalFacturas(clienteIds: string[], cursor: CursorFactura | null = null, busqueda = "", signal?: AbortSignal) {
  if (!clienteIds.length) return [];
  const termino = busqueda.trim();
  // El filtro de relación no debe ocultar facturas que coinciden por número.
  const base = termino
    ? supabase.from("facturas")
      .select(`${PORTAL_FACTURA_LIST_COLUMNS},coincide:embarques!facturas_embarque_id_fkey()`)
      .is("deleted_at", null)
    : supabase.from("facturas").select(PORTAL_FACTURA_LIST_COLUMNS).is("deleted_at", null);
  const query = base
    .in("cliente_id", clienteIds)
    .in("estado", [...FACTURA_ESTADOS_VIVOS])
    .order("fecha_emision", { ascending: false }).order("id")
    .limit(TAMANO_PAGINA_FACTURAS + 1);
  if (cursor) {
    const { fecha_emision: fecha, id } = cursor;
    query.or(`fecha_emision.lt.${fecha},and(fecha_emision.eq.${fecha},id.gt.${id})`);
  }
  if (termino) {
    query.is("coincide.deleted_at", null)
      .ilike("coincide.expediente", ilikePattern(termino))
      .or(`${orIlike(["numero", "expediente"], termino)},and(or(expediente.is.null,expediente.eq.""),coincide.not.is.null)`);
  }
  if (signal) query.abortSignal(signal);
  const datos = (await unwrap(query)) ?? [];

  const ids = datos.filter((f) => f.estado === "Pagada").map((f) => f.id);
  const embarqueIds = datos.filter((f) => !f.expediente && f.embarque_id).map((f) => f.embarque_id as string);
  const [estados, embs] = await Promise.all([
    estadosPagadas(ids),
    fetchInChunks(embarqueIds, async (lote) => (await unwrap(
      supabase.from("embarques").select("id, expediente").in("id", lote).is("deleted_at", null),
    )) ?? []),
  ]);
  const expById = new Map(embs.map((e) => [e.id, e.expediente]));
  return datos.map((f) => ({
    ...f,
    estado: estados.get(f.id) ?? f.estado,
    embarque_expediente: f.embarque_id ? expById.get(f.embarque_id) ?? null : null,
  }));
}

export async function fetchPortalFactura(id: string) {
  const data = await unwrap(
    supabase
      .from("facturas")
      .select(PORTAL_FACTURA_DETAIL_COLUMNS)
      .eq("id", id)
      .is("deleted_at", null)
      .maybeSingle(),
  );
  // B-106: expediente de respaldo desde el embarque vinculado (tolera RLS).
  let embarque_expediente: string | null = null;
  if (data && !data.expediente && data.embarque_id) {
    const { data: emb } = await supabase
      .from("embarques")
      .select("expediente")
      .eq("id", data.embarque_id)
      .is("deleted_at", null)
      .maybeSingle();
    embarque_expediente = emb?.expediente ?? null;
  }
  return data ? { ...data, embarque_expediente } : data;
}

export async function fetchPortalPagosFactura(facturaId: string) {
  return (await unwrap(
    supabase
      .from("pagos_factura")
      .select(PORTAL_PAGO_FACTURA_COLUMNS)
      .eq("factura_id", facturaId)
      // A6: el cliente no debe ver pagos que fueron eliminados internamente.
      .is("deleted_at", null)
      .order("fecha_pago", { ascending: false })
      .limit(PORTAL_RELATED_MAX),
  )) ?? [];
}

// B-082: notas de crédito aplicadas de una factura. Misma regla que el
// estado de cuenta (estadoCuenta.ts): solo "Aplicada" y no borradas.
export async function fetchPortalNotasCreditoFactura(facturaId: string) {
  return (await unwrap(
    supabase
      .from("factura_notas_credito")
      .select(PORTAL_NOTA_CREDITO_COLUMNS)
      .eq("factura_id", facturaId)
      .in("estado", [...NC_CLIENTE_ESTADOS_VIGENTES])
      // Fase Q.1: ocultar registros borrados al cliente.
      .is("deleted_at", null)
      .order("fecha_emision", { ascending: false })
      .limit(PORTAL_RELATED_MAX),
  )) ?? [];
}
