/**
 * Recuperación de claims de REPs (pagos_factura). Extraído de `recuperar.ts`
 * (Power of 10: archivos ≤250 líneas).
 */
import { type SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { registrarBitacoraEdge } from "../_shared/bitacora.ts";
import { jsonResponse } from "../_shared/response.ts";
import { FACTURAPI_BASE } from "../_shared/facturapiAuth.ts";
import { getFacturapiClient, type FacturapiClientResolved, withFacturapiTimeout } from "../_shared/facturapiClient.ts";
import { exigirInvoices } from "../_shared/facturapiSdk.ts";
import { ambienteCfdiOrigen, MENSAJE_AMBIENTE_CFDI_ORIGEN } from "../_shared/perfilCfdiOrigen.ts";
import { respaldarXmlTimbrado, type RespaldoResult } from "../_shared/respaldarXmlTimbrado.ts";
import { type FapiInvoice, type UserIdentity } from "./recuperar.tipos.ts";
import { MIN_EDAD_LIBERACION_MINUTOS } from "../_shared/timbradoPendiente.ts";

/* ── EF-01 — recuperación de claims en REPs (pagos_factura) ──────────────
 * facturapi-emitir-rep reclama la fila con PENDING:<uuid> y envía ese tag
 * como external_id. Si la edge muere entre el timbrado y el persist, el
 * pago queda 409 ya_timbrado_rep para siempre: estas funciones extienden a
 * `pagos_factura` la misma reconciliación que ya existía para facturas/NC. */

export interface PagoRow {
  id: string;
  organization_id: string;
  facturapi_rep_id: string | null;
  facturapi_rep_claim_at: string | null;
  /** P0-A: id remoto del intento de REP con timbrado pendiente (si hubo). */
  facturapi_rep_pendiente_id?: string | null;
  factura_id: string | null;
}

export async function loadPago(supabase: SupabaseClient, pagoId: string): Promise<PagoRow | Response> {
  const { data: pago, error: pErr } = await supabase
    .from("pagos_factura")
    .select("id, organization_id, facturapi_rep_id, facturapi_rep_claim_at, facturapi_rep_pendiente_id, factura_id")
    .eq("id", pagoId)
    .is("deleted_at", null)
    .maybeSingle<PagoRow>();
  if (pErr || !pago) return jsonResponse({ error: "pago_not_found" }, 404);
  return pago;
}

interface FacturaOrigenPago {
  organization_id: string;
  cliente_id: string;
  ambiente: string | null;
  facturapi_id: string | null;
  uuid_fiscal: string | null;
}

/** Busca el REP legacy en el ambiente que se utilizó para emitirlo. */
export async function resolverClientePagoLegacy(
  supabase: SupabaseClient,
  admin: SupabaseClient,
  pago: Pick<PagoRow, "factura_id" | "organization_id">,
  json: (body: unknown, status?: number) => Response,
  resolver = getFacturapiClient,
): Promise<{ facturapi: FacturapiClientResolved; factura: FacturaOrigenPago } | Response> {
  const ambienteNoVerificado = () =>
    json({ error: "ambiente_cfdi_origen", message: MENSAJE_AMBIENTE_CFDI_ORIGEN }, 409);
  if (!pago.factura_id) return ambienteNoVerificado();

  const { data: factura, error } = await supabase.from("facturas")
    .select("organization_id, cliente_id, ambiente, facturapi_id, uuid_fiscal")
    .eq("id", pago.factura_id)
    .eq("organization_id", pago.organization_id)
    .is("deleted_at", null)
    .maybeSingle<FacturaOrigenPago>();
  if (error || !factura) return ambienteNoVerificado();

  const ambiente = ambienteCfdiOrigen(factura, pago.organization_id);
  if (!ambiente) return ambienteNoVerificado();
  const resolved = await resolver(admin, pago.organization_id, ambiente);
  if (!resolved.ok) return json({ error: resolved.data.error, message: resolved.data.message }, resolved.data.status);
  return resolved.data.ambiente === ambiente ? { facturapi: resolved.data, factura } : ambienteNoVerificado();
}

/** Confirma que una búsqueda sin resultados se hizo con acceso a la factura original. */
export async function verificarFacturaOrigenPagoLegacy(
  client: FacturapiClientResolved["client"],
  factura: Pick<FacturaOrigenPago, "facturapi_id" | "uuid_fiscal">,
): Promise<boolean> {
  const id = factura.facturapi_id;
  const uuid = factura.uuid_fiscal?.trim().toUpperCase();
  if (!id || id.startsWith("PENDING:") || !uuid) return false;

  try {
    const invoices = exigirInvoices(client, "retrieve");
    const remota = await withFacturapiTimeout("invoices.retrieve", invoices.retrieve(id));
    return remota?.id === id && typeof remota.uuid === "string" && remota.uuid.trim().toUpperCase() === uuid;
  } catch {
    return false;
  }
}

export interface PromoverPagoInput {
  supabase: SupabaseClient; pago: PagoRow; match: FapiInvoice; claimTag: string; user: UserIdentity; apiKey: string; ambiente: string;
}

/**
 * Adopta el REP (complemento de pago) que FacturAPI sí timbró con el
 * `external_id` del claim. Espejo de `promoverFactura`/`promoverNc`.
 */
export async function promoverPago(input: PromoverPagoInput): Promise<Response> {
  const { supabase, pago, match, claimTag, user, apiKey, ambiente } = input;
  const facturapiId = match.id!;
  const uuid = match.uuid!;
  const folio = match.folio_number ?? 0;
  const serieTimbrada = match.series ?? "";
  const pdfUrl = `${FACTURAPI_BASE}/invoices/${facturapiId}/pdf`;
  const xmlUrl = `${FACTURAPI_BASE}/invoices/${facturapiId}/xml`;

  const respaldo: RespaldoResult = apiKey
    ? await respaldarXmlTimbrado({ supabase, apiKey, facturapiId, organizationId: pago.organization_id, uuid, folder: "rep" })
    : { path: null, status: "skipped" };

  const { error: updErr, data: updRow } = await supabase
    .from("pagos_factura")
    .update({
      facturapi_rep_id: facturapiId,
      facturapi_rep_claim_at: null,
      // P0-A: el intento pendiente quedó resuelto.
      facturapi_rep_pendiente_id: null,
      facturapi_rep_pendiente_at: null,
      uuid_rep: uuid,
      folio_rep: folio,
      serie_rep: serieTimbrada,
      rep_pdf_url: pdfUrl,
      rep_xml_url: xmlUrl,
      rep_xml_backup_path: respaldo.path,
      estado_rep: "Timbrado",
      ambiente,
      timbrado_rep_en: match.date ?? new Date().toISOString(),
      timbrado_rep_por: user.id,
      rep_error: null,
    })
    .eq("id", pago.id)
    // Persistir sólo si seguimos poseyendo el claim — evita pisar el
    // facturapi_rep_id de otro timbrado concurrente.
    .eq("facturapi_rep_id", claimTag)
    .select("id")
    .maybeSingle();
  if (updErr) {
    console.error("[facturapi-recuperar-claim] db_update_failed (pago)", { pagoId: pago.id, code: (updErr as { code?: unknown } | null)?.code });
    return jsonResponse({ error: "db_update_failed" }, 500);
  }
  if (!updRow) return jsonResponse({ outcome: "claim_perdido", message: "El claim cambió mientras se recuperaba; revisa el estado actual." }, 409);

  await registrarBitacoraEdge(supabase, {
    organizationId: pago.organization_id, usuarioId: user.id, usuarioEmail: user.email, modulo: "facturacion",
    accion: "facturapi_rep_claim_recuperado_promovido", entidadId: pago.id, entidadNombre: `${serieTimbrada}${folio}`,
    detalles: {
      facturapi_id: facturapiId, uuid, folio, serie: serieTimbrada, external_id: claimTag,
      xml_backup: { status: respaldo.status, path: respaldo.path, error: respaldo.error ?? null },
    },
  });
  return jsonResponse({ outcome: "promovido", message: "Se recuperó el REP que ya estaba timbrado en FacturAPI.", facturapi_id: facturapiId, uuid, folio, serie: serieTimbrada });
}

/** Libera el claim de un REP cuando FacturAPI NO tiene el CFDI, vía RPC `liberar_claim_rep_huerfano`. */
export interface LiberarClaimPagoInput {
  supabase: SupabaseClient;
  pago: PagoRow;
  claimTag: string;
  edadMin: number;
  user: UserIdentity;
  falloRemotoConfirmado?: boolean;
}

export async function liberarClaimPago(input: LiberarClaimPagoInput): Promise<Response> {
  const { supabase, pago, claimTag, edadMin, user, falloRemotoConfirmado = false } = input;
  // P0-A.5: para no_encontrado se usa la ventana segura de 60 min. Para fallo
  // remoto confirmado (`status: "failed"`), se envía 0; la RPC SQL aplica
  // GREATEST(p_min_edad_minutos, 1), siempre satisfecho porque validarClaim ya
  // exige MIN_EDAD_MINUTOS = 3.
  const minEdad = falloRemotoConfirmado ? 0 : MIN_EDAD_LIBERACION_MINUTOS;
  const { data: liberado, error: rpcErr } = await supabase.rpc(
    "liberar_claim_rep_huerfano",
    { p_pago_id: pago.id, p_min_edad_minutos: minEdad },
  );
  if (rpcErr) {
    console.error("[facturapi-recuperar-claim] release_failed (pago)", { pagoId: pago.id, code: (rpcErr as { code?: unknown } | null)?.code });
    return jsonResponse({ error: "release_failed" }, 500);
  }

  await registrarBitacoraEdge(supabase, {
    organizationId: pago.organization_id, usuarioId: user.id, usuarioEmail: user.email, modulo: "facturacion",
    accion: "facturapi_rep_claim_recuperado_liberado", entidadId: pago.id, entidadNombre: "",
    detalles: {
      liberado: !!liberado,
      external_id: claimTag,
      edad_minutos: Math.round(edadMin * 10) / 10,
      ...(falloRemotoConfirmado ? { fallo_remoto_confirmado: true } : {}),
    },
  });

  return jsonResponse({
    outcome: liberado ? "liberado" : "sin_cambios",
    message: liberado
      ? (falloRemotoConfirmado
        ? "FacturAPI confirmó que el timbrado falló; se liberó el claim del REP para reintentar."
        : "No hay CFDI timbrado en FacturAPI; se liberó el claim del REP para reintentar.")
      : (falloRemotoConfirmado
        ? "FacturAPI confirmó que el timbrado falló, pero el claim ya no cumplía condiciones para liberarse."
        : "No hay CFDI en FacturAPI, pero el claim ya no cumplía condiciones para liberarse."),
    edad_minutos: Math.round(edadMin * 10) / 10,
  });
}

