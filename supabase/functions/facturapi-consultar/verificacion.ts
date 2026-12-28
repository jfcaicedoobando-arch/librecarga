/**
 * verificacion — Orquesta la verificación documental de una factura:
 * descarga el XML del CFDI y de cada REP timbrado, los compara contra la BD y
 * consulta el estatus real en el SAT. Además reconcilia el REP local cuando el
 * SAT/FacturApi lo reportan cancelado y la BD todavía no.
 */
import { FACTURAPI_BASE, basicAuthHeader } from "../_shared/facturapiAuth.ts";
import { registrarBitacoraEdge } from "../_shared/bitacora.ts";
import type { EstatusSat } from "../_shared/satConsulta.ts";
import {
  CFDI_META_VACIO,
  compararFacturaXml,
  compararRepXml,
  descargarXml,
  leerMetaCfdi,
  leerPagoComplemento,
  verificarSat,
  type CfdiMeta,
  type FacturaComparable,
} from "./xmlSat.ts";

import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";

export interface XmlVerificado extends CfdiMeta {
  disponible: boolean;
  estatus_sat: EstatusSat;
  sat_detalle: string;
  diferencias: string[];
  error: string | null;
}

export interface RepVerificado {
  pago_id: string;
  folio: string | null;
  fecha_pago: string | null;
  estado_rep: string | null;
  rep_cancellation_status: string | null;
  remoto_cancellation_status: string | null;
  remoto_status: string | null;
  uuid: string | null;
  monto: number | null;
  moneda: string | null;
  estatus_sat: EstatusSat;
  diferencias: string[];
  reconciliado: boolean;
  error: string | null;
}

interface PagoRow {
  id: string;
  facturapi_rep_id: string | null;
  /** P0-A: id remoto del intento de REP con timbrado pendiente. */
  facturapi_rep_pendiente_id: string | null;
  uuid_rep: string | null;
  serie_rep: string | null;
  folio_rep: number | null;
  fecha_pago: string | null;
  monto: number | null;
  moneda: string | null;
  estado_rep: string | null;
  rep_cancellation_status: string | null;
}

function esPagoRow(p: unknown): p is PagoRow {
  if (!p || typeof p !== "object" || !("id" in p) || typeof p.id !== "string" || !p.id) return false;
  const campos: Record<string, unknown> = { ...p };
  return ["facturapi_rep_id", "facturapi_rep_pendiente_id", "uuid_rep", "serie_rep",
    "fecha_pago", "moneda", "estado_rep", "rep_cancellation_status"]
    .every(k => campos[k] === null || typeof campos[k] === "string")
    && ["folio_rep", "monto"].every(k => campos[k] === null || Number.isFinite(campos[k]));
}

const REP_FETCH_TIMEOUT_MS = 15_000;

async function remotoRep(apiKey: string, id: string): Promise<{ status: string | null; cancellation_status: string | null }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REP_FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(`${FACTURAPI_BASE}/invoices/${id}`, {
      headers: { Authorization: basicAuthHeader(apiKey) },
      signal: ctrl.signal,
    });
    if (!res.ok) {
      await res.text();
      return { status: null, cancellation_status: null };
    }
    const body = await res.json() as { status?: string; cancellation_status?: string };
    return {
      status: (body.status ?? "").toLowerCase() || null,
      cancellation_status: (body.cancellation_status ?? "").toLowerCase() || null,
    };
  } catch {
    return { status: null, cancellation_status: null };
  } finally {
    clearTimeout(timer);
  }
}

/** Verifica el XML de la factura emitida y su estatus en el SAT. */
export async function verificarXmlFactura(
  apiKey: string,
  facturapiId: string,
  bd: FacturaComparable,
): Promise<XmlVerificado> {
  try {
    const xml = await descargarXml(apiKey, facturapiId);
    const meta = leerMetaCfdi(xml);
    const sat = await verificarSat(meta);
    return {
      ...meta,
      disponible: true,
      estatus_sat: sat.estatus,
      sat_detalle: sat.raw,
      diferencias: compararFacturaXml(meta, bd),
      error: null,
    };
  } catch (err) {
    // Ola 14 · R5EF-03: detalle al log, genérico al cliente.
    console.error("facturapi-consultar verificarDocumento:", err instanceof Error ? err.message : err);
    return {
      ...CFDI_META_VACIO,
      disponible: false,
      estatus_sat: "Error",
      sat_detalle: "",
      diferencias: [],
      error: "LC_FACTURAPI_DOC_NO_VERIFICABLE: No se pudo descargar o verificar el documento.",
    };
  }
}

function folioRep(p: PagoRow): string | null {
  if (p.folio_rep == null) return null;
  return `${p.serie_rep ?? ""}${p.folio_rep}`;
}

/** ¿Hay que marcar el REP local como cancelado? */
function debeCancelarse(remoto: { status: string | null; cancellation_status: string | null }, sat: EstatusSat, local: PagoRow): boolean {
  const yaCancelado = (local.rep_cancellation_status ?? "").toLowerCase() === "accepted";
  const cancelado = remoto.cancellation_status === "accepted" || remoto.status === "canceled" || sat === "Cancelado";
  return cancelado && !yaCancelado;
}

export async function reconciliarRepCancelado(
  supabase: SupabaseClient,
  args: { p: PagoRow; organizationId: string; remoto: { status: string | null; cancellation_status: string | null }; estatusSat: EstatusSat; user?: { id: string; email?: string } },
): Promise<boolean> {
  const { p, organizationId, remoto, estatusSat, user } = args;
  if (!debeCancelarse(remoto, estatusSat, p) || !p.facturapi_rep_id) return false;
  const patch = { estado_rep: "Cancelado", rep_cancellation_status: "accepted", rep_cancelado_en: new Date().toISOString() };
  // El pago conserva su id al canjear un REP. Una respuesta tardía sólo puede cambiar el documento consultado.
  const query = supabase.from("pagos_factura").update(patch).eq("id", p.id).eq("organization_id", organizationId)
    .eq("facturapi_rep_id", p.facturapi_rep_id).is("deleted_at", null);
  if (p.facturapi_rep_pendiente_id) query.eq("facturapi_rep_pendiente_id", p.facturapi_rep_pendiente_id);
  if (p.uuid_rep) query.eq("uuid_rep", p.uuid_rep);
  else query.is("uuid_rep", null);
  if (p.rep_cancellation_status == null) query.is("rep_cancellation_status", null);
  else query.eq("rep_cancellation_status", p.rep_cancellation_status);
  const { data, error } = await query.select("id").maybeSingle();
  if (error || !data) return false;
  await registrarBitacoraEdge(supabase, {
    organizationId, usuarioId: user?.id ?? null, usuarioEmail: user?.email,
    modulo: "facturacion", accion: "facturapi_rep_consulta_reconciliada",
    entidadId: p.id, detalles: { via: "consulta_factura", outcome: "accepted", patch },
  });
  return true;
}

async function verificarRep(
  supabase: SupabaseClient,
  apiKey: string,
  p: PagoRow,
  organizationId: string,
  user?: { id: string; email?: string },
): Promise<RepVerificado> {
  const base: RepVerificado = {
    pago_id: p.id,
    folio: folioRep(p),
    fecha_pago: p.fecha_pago ?? null,
    estado_rep: p.estado_rep ?? null,
    rep_cancellation_status: (p.rep_cancellation_status ?? "none").toLowerCase(),
    remoto_cancellation_status: null,
    remoto_status: null,
    uuid: p.uuid_rep ?? null,
    monto: p.monto ?? null,
    moneda: p.moneda ?? null,
    estatus_sat: "No verificable",
    diferencias: [],
    reconciliado: false,
    error: null,
  };
  // P0-C: si el claim sigue PENDING, el documento remoto es el intento pendiente.
  const repId = p.facturapi_rep_id!.startsWith("PENDING:")
    ? p.facturapi_rep_pendiente_id!
    : p.facturapi_rep_id!;
  try {
    const [xml, remoto] = await Promise.all([descargarXml(apiKey, repId), remotoRep(apiKey, repId)]);
    const meta = leerMetaCfdi(xml);
    const pagoXml = leerPagoComplemento(xml);
    const sat = await verificarSat(meta);
    const diferencias = compararRepXml(meta, pagoXml, {
      uuid_rep: p.uuid_rep ?? null,
      monto: p.monto ?? null,
      moneda: p.moneda ?? null,
    });
    const reconciliado = await reconciliarRepCancelado(supabase, { p, organizationId, remoto, estatusSat: sat.estatus, user });
    return {
      ...base,
      uuid: meta.uuid ?? base.uuid,
      remoto_cancellation_status: remoto.cancellation_status,
      remoto_status: remoto.status,
      estatus_sat: sat.estatus,
      diferencias,
      reconciliado,
    };
  } catch (err) {
    console.error("facturapi-consultar verificarRep:", err instanceof Error ? err.message : err);
    return {
      ...base,
      estatus_sat: "Error",
      error: "LC_FACTURAPI_DOC_NO_VERIFICABLE: No se pudo descargar o verificar el documento.",
    };
  }
}

/** Verifica todos los REPs timbrados de la factura (incluidos los cancelados). */
export async function verificarReps(
  supabase: SupabaseClient,
  apiKey: string,
  facturaId: string,
  organizationId: string,
  user?: { id: string; email?: string },
): Promise<RepVerificado[]> {
  const { data, error } = await supabase
    .from("pagos_factura")
    .select("id, facturapi_rep_id, facturapi_rep_pendiente_id, uuid_rep, serie_rep, folio_rep, fecha_pago, monto, moneda, estado_rep, rep_cancellation_status")
    .eq("factura_id", facturaId)
    .eq("organization_id", organizationId)
    .is("deleted_at", null)
    .order("fecha_pago", { ascending: true })
    .limit(25);
  if (error || !Array.isArray(data) || !data.every(esPagoRow)) {
    throw new Error("No se pudieron verificar los pagos de la factura");
  }
  // P0-C: un claim PENDING sólo se verifica si dejó id remoto del intento.
  const pagos = data.filter(
    (p) => !!p.facturapi_rep_id
      && (!p.facturapi_rep_id.startsWith("PENDING:") || !!p.facturapi_rep_pendiente_id),
  );
  const out: RepVerificado[] = [];
  // Secuencial: cada REP hace 2 llamadas a FacturApi + 1 al SAT; el paralelismo
  // masivo dispara rate limits y agota el tiempo de la edge function.
  for (const p of pagos) out.push(await verificarRep(supabase, apiKey, p, organizationId, user));
  return out;
}

/** Divergencias legibles para la lista global del diálogo. */
export function divergenciasDocumentales(xml: XmlVerificado | null, reps: RepVerificado[]): string[] {
  const out: string[] = [];
  if (xml?.error) out.push(`XML de la factura: no se pudo descargar (${xml.error})`);
  for (const d of xml?.diferencias ?? []) out.push(`Factura · ${d}`);
  if (xml && xml.estatus_sat === "Cancelado") out.push("SAT: la factura está CANCELADA en el SAT.");
  for (const r of reps) {
    const ref = r.folio ? `REP ${r.folio}` : `REP ${r.pago_id.slice(0, 8)}`;
    if (r.error) out.push(`${ref}: no se pudo verificar el XML (${r.error})`);
    for (const d of r.diferencias) out.push(`${ref} · ${d}`);
    if (r.estatus_sat === "Cancelado" && r.rep_cancellation_status !== "accepted" && !r.reconciliado) {
      out.push(`${ref}: cancelado en el SAT pero vigente en Libre Carga.`);
    }
  }
  return out;
}
