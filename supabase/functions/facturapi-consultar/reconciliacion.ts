/**
 * Helpers de consulta/reconciliación para `facturapi-consultar`.
 * Separado del handler para respetar el límite de líneas por archivo.
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { getFacturapiClient, withFacturapiTimeout } from "../_shared/facturapiClient.ts";
import { exigirInvoices } from "../_shared/facturapiSdk.ts";
import { registrarBitacoraEdge } from "../_shared/bitacora.ts";
import { jsonResponse } from "../_shared/response.ts";
import { resolveFacturapiKey, facturapiResolverClient } from "../_shared/facturapiAuth.ts";
import { resolveNextAction, type FapiInvoiceStatus } from "../_shared/facturapiReconciliarFactura.ts";
import {
  divergenciasDocumentales,
  verificarReps,
  verificarXmlFactura,
  type RepVerificado,
  type XmlVerificado,
} from "./verificacion.ts";

export interface FapiInvoiceRemote extends FapiInvoiceStatus {
  id?: string;
  uuid?: string;
  folio_number?: number;
  series?: string;
  canceled_at?: string | null;
  related_documents?: Array<{
    relationship?: string;
    documents?: Array<string | { uuid?: string; folio_number?: number; series?: string; total?: number }>;
  }>;
}

export interface LocalFactura {
  id: string;
  facturapi_id: string;
  organization_id: string;
  estado: string | null;
  cancellation_status: string | null;
  uuid_fiscal: string | null;
  sustituida_por: string | null;
  total: number | null;
  moneda: string | null;
  rfc_cliente: string | null;
  ambiente?: "sandbox" | "live" | null;
}

function normalizarAmbiente(raw: string | null | undefined): "sandbox" | "live" | undefined {
  return raw === "sandbox" || raw === "live" ? raw : undefined;
}

export type SBClient = SupabaseClient;

export async function loadFactura(
  supabase: SBClient,
  facturaId: string,
  authorize?: (organizationId: string) => Promise<boolean>,
): Promise<{ ok: true; factura: LocalFactura } | { ok: false; res: Response }> {
  const { data, error } = await supabase
    .from("facturas")
    .select("id, facturapi_id, organization_id, estado, cancellation_status, uuid_fiscal, sustituida_por, total, moneda, rfc_cliente, ambiente, deleted_at")
    .eq("id", facturaId)
    .maybeSingle();
  if (error || !data) return { ok: false, res: jsonResponse({ error: "factura_not_found" }, 404) };
  if (authorize && !(await authorize(data.organization_id))) {
    return { ok: false, res: jsonResponse({ error: "forbidden" }, 403) };
  }
  if (data.deleted_at) {
    return { ok: false, res: jsonResponse({ error: "factura_eliminada", message: "La factura fue eliminada." }, 404) };
  }
  if (!data.facturapi_id || data.facturapi_id.startsWith("PENDING:")) {
    return { ok: false, res: jsonResponse({ error: "no_timbrada" }, 409) };
  }
  return { ok: true, factura: data as LocalFactura };
}

export async function fetchRemote(supabase: SBClient, factura: LocalFactura): Promise<
  { ok: true; remote: FapiInvoiceRemote } | { ok: false; res: Response }
> {
  const ambiente = normalizarAmbiente(factura.ambiente);
  const resolved = await getFacturapiClient(supabase, factura.organization_id, ambiente);
  if (!resolved.ok) {
    return {
      ok: false,
      res: jsonResponse({ error: resolved.data.error, message: resolved.data.message }, resolved.data.status),
    };
  }
  try {
    const invoices = exigirInvoices(resolved.data.client, "retrieve");
    const maybeUpdateStatus = (invoices as { updateStatus?: (id: string) => Promise<unknown> }).updateStatus;
    let remote: FapiInvoiceRemote;
    if (
      ["pending", "verifying"].includes((factura.cancellation_status ?? "").toLowerCase()) &&
      typeof maybeUpdateStatus === "function"
    ) {
      try {
        remote = await withFacturapiTimeout(
          "invoices.updateStatus",
          maybeUpdateStatus.call(invoices, factura.facturapi_id),
          15_000,
        ) as FapiInvoiceRemote;
      } catch {
        remote = await withFacturapiTimeout(
          "invoices.retrieve",
          invoices.retrieve(factura.facturapi_id),
          15_000,
        ) as FapiInvoiceRemote;
      }
    } else {
      remote = await withFacturapiTimeout(
        "invoices.retrieve",
        invoices.retrieve(factura.facturapi_id),
        15_000,
      ) as FapiInvoiceRemote;
    }
    return { ok: true, remote };
  } catch (err) {
    console.error("[facturapi-consultar] error al consultar FacturApi", err instanceof Error ? err.message : String(err));
    return {
      ok: false,
      res: jsonResponse({ error: "facturapi_error", message: "No pudimos consultar el estado en FacturApi en este momento." }, 502),
    };
  }
}

export function computeDivergencias(remote: FapiInvoiceRemote, factura: LocalFactura): string[] {
  const remoteStatus = (remote.status ?? "").toLowerCase();
  const remoteCancellation = (remote.cancellation_status ?? "none").toLowerCase();
  const localCancellation = (factura.cancellation_status ?? "none").toLowerCase();
  const localEstado = (factura.estado ?? "").toLowerCase();
  const out: string[] = [];
  if (remoteCancellation !== localCancellation) {
    out.push(`cancellation_status: BD='${localCancellation}' ≠ FacturApi='${remoteCancellation}'`);
  }
  if (remoteStatus === "canceled" && localEstado !== "cancelada" && localEstado !== "sustituida") {
    out.push(`status: BD='${localEstado}' ≠ FacturApi='${remoteStatus}'`);
  }
  return out;
}

export async function reconciliarSiAplica(
  supabase: SBClient,
  factura: LocalFactura,
  remote: FapiInvoiceRemote,
  divergencias: string[],
  user: { id: string; email?: string; client?: SBClient },
): Promise<boolean> {
  if (divergencias.length === 0) return false;
  const decision = resolveNextAction(
    remote,
    {
      cancellation_status: (factura.cancellation_status ?? "none").toLowerCase(),
      sustituida_por: factura.sustituida_por ?? null,
    },
    new Date().toISOString(),
  );
  if (decision.outcome === "no_change" || Object.keys(decision.patch).length === 0) return false;
  if (decision.outcome === "accepted") {
    // Conserva el JWT del usuario para que la RPC aplique sus permisos fiscales.
    const { error } = await (user.client ?? supabase).rpc("cerrar_cancelacion_factura_facturapi", {
      p_factura_id: factura.id,
    });
    if (error) return false;
  } else {
    const update = supabase.from("facturas").update(decision.patch)
      .eq("id", factura.id).eq("organization_id", factura.organization_id).is("deleted_at", null);
    const { data, error } = await (factura.cancellation_status === null
      ? update.is("cancellation_status", null)
      : update.eq("cancellation_status", factura.cancellation_status)).select("id").maybeSingle();
    if (error || !data) return false;
  }
  await registrarBitacoraEdge(supabase, {
    organizationId: factura.organization_id,
    usuarioId: user.id,
    usuarioEmail: user.email,
    modulo: "facturacion",
    accion: "facturapi_consulta_reconciliada",
    entidadId: factura.id,
    detalles: { outcome: decision.outcome, patch: decision.patch, divergencias },
  });
  return true;
}

function flattenRelated(remote: FapiInvoiceRemote) {
  return (remote.related_documents ?? []).flatMap((rel) => {
    const docs = rel.documents ?? [];
    return docs.map((d) => (typeof d === "string"
      ? { relationship: rel.relationship ?? null, id: d }
      : {
          relationship: rel.relationship ?? null,
          uuid: d.uuid ?? null,
          folio: d.folio_number ?? null,
          serie: d.series ?? null,
          total: d.total ?? null,
        }));
  });
}

export function buildResponse(
  factura: LocalFactura,
  remote: FapiInvoiceRemote,
  divergencias: string[],
  reconciliada: boolean,
) {
  return {
    ok: true,
    reconciliada,
    divergencias,
    remoto: {
      status: (remote.status ?? "").toLowerCase() || null,
      cancellation_status: (remote.cancellation_status ?? "none").toLowerCase(),
      canceled_at: remote.canceled_at ?? null,
      uuid: remote.uuid ?? null,
      folio: remote.folio_number ?? null,
      serie: remote.series ?? null,
      related_documents: flattenRelated(remote),
    },
    local: {
      estado: factura.estado,
      cancellation_status: (factura.cancellation_status ?? "none").toLowerCase(),
      uuid_fiscal: factura.uuid_fiscal ?? null,
    },
  };
}

interface Documental {
  xml: XmlVerificado | null;
  reps: RepVerificado[];
  divergencias: string[];
}

/**
 * Verificación documental: XML de la factura + XML de cada REP timbrado y su
 * estatus real en el SAT. Nunca tumba la respuesta: si FacturApi no entrega la
 * API key o el XML, se devuelve `xml: null` y la lista de REPs vacía.
 */
export async function verificarDocumentos(
  supabase: SBClient,
  factura: LocalFactura,
  user: { id: string; email?: string },
): Promise<Documental> {
  const ambiente = normalizarAmbiente(factura.ambiente);
  const resolved = await resolveFacturapiKey(
    facturapiResolverClient(supabase),
    factura.organization_id,
    ambiente,
  );
  if (!resolved.ok) return { xml: null, reps: [], divergencias: [] };
  const apiKey = resolved.data.apiKey;
  const xml = await verificarXmlFactura(apiKey, factura.facturapi_id, {
    uuid_fiscal: factura.uuid_fiscal,
    total: factura.total,
    moneda: factura.moneda,
    rfc_cliente: factura.rfc_cliente,
  });
  const reps = await verificarReps(supabase, apiKey, factura.id, factura.organization_id, user);
  const divergencias = divergenciasDocumentales(xml, reps);
  await registrarBitacoraEdge(supabase, {
    organizationId: factura.organization_id,
    usuarioId: user.id,
    usuarioEmail: user.email,
    modulo: "facturacion",
    accion: "facturapi_consulta_xml_sat",
    entidadId: factura.id,
    detalles: {
      estatus_sat_factura: xml.estatus_sat,
      reps_verificados: reps.length,
      reps_reconciliados: reps.filter((r) => r.reconciliado).length,
      divergencias,
    },
  });
  return { xml, reps, divergencias };
}
