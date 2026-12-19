/**
 * Lógica de negocio de `facturapi-recuperar-claim` extraída para reducir la
 * complejidad ciclomática del handler HTTP.
 */
import { type SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { registrarBitacoraEdge } from "../_shared/bitacora.ts";
import { jsonResponse } from "../_shared/response.ts";
import { withFacturapiTimeout, FacturapiTimeoutError } from "../_shared/facturapiClient.ts";
import {
  esTimbradoFallido,
  esTimbradoValido,
  MIN_EDAD_LIBERACION_MINUTOS,
} from "../_shared/timbradoPendiente.ts";
import { exigirInvoices, esContratoSdkError, cuerpoContratoSdk } from "../_shared/facturapiSdk.ts";

export { MIN_EDAD_MINUTOS, type UserIdentity, type FapiInvoice } from "./recuperar.tipos.ts";
import { MIN_EDAD_MINUTOS, type UserIdentity, type FapiInvoice } from "./recuperar.tipos.ts";

// Ola 5 · RG4-4: la misma recuperación aplica a notas de crédito (claim
// PENDING:<uuid> + external_id desde Ola 4 · N1).
export interface ReqBody { factura_id?: string; nota_credito_id?: string; pago_id?: string }
export interface FacturaRow {
  id: string;
  organization_id: string;
  facturapi_id: string | null;
  facturapi_claim_at: string | null;
  /** P0-A: id remoto del intento con timbrado pendiente (si hubo). */
  facturapi_pendiente_id?: string | null;
  serie: string | null;
  numero: string | null;
  uso_cfdi?: string | null;
  evaluacion_fiscal?: unknown;
}

/**
 * P2-C: el cliente llega opaco desde el SDK y lo tipa el adaptador
 * `_shared/facturapiSdk.ts` (`exigirInvoices(client, "list")`). Ya no se
 * declara aquí una forma local del SDK.
 */
export type FapiClient = unknown;

/**
 * REF-09: resultado tri-estado de la búsqueda por external_id.
 * - "encontrado": el CFDI existe en FacturAPI → promover.
 * - "no_encontrado": se agotaron TODAS las páginas → seguro liberar.
 * - "incierto": la búsqueda quedó truncada (tope de páginas o total_pages
 *   ausente con página llena) → NUNCA liberar; devolver sin_cambios.
 */
export type BusquedaCfdi =
  | { kind: "encontrado"; invoice: FapiInvoice }
  /** P0-C: existe en FacturAPI pero sigue sin timbre (`pending`/sin UUID). */
  | { kind: "pendiente_remoto"; invoice: FapiInvoice }
  /** Estado terminal `failed` confirmado por FacturAPI → seguro liberar. */
  | { kind: "fallido_remoto"; invoice: FapiInvoice }
  | { kind: "no_encontrado" }
  | { kind: "incierto"; paginasRevisadas: number };

export async function loadFactura(supabase: SupabaseClient, facturaId: string): Promise<FacturaRow | Response> {
  const { data: factura, error: fErr } = await supabase
    .from("facturas")
    .select("id, organization_id, facturapi_id, facturapi_claim_at, facturapi_pendiente_id, serie, numero, uso_cfdi, evaluacion_fiscal")
    .eq("id", facturaId)
    .is("deleted_at", null)
    .maybeSingle<FacturaRow>();
  if (fErr || !factura) return jsonResponse({ error: "factura_not_found" }, 404);
  return factura;
}

/** Ola 5 · RG4-4: fila mínima con claim; la comparten `facturas` y `factura_notas_credito`. */
export interface ClaimRow { facturapi_id: string | null; facturapi_claim_at: string | null }

export function validarClaim(row: ClaimRow, entidad = "factura"): { claimTag: string; edadMin: number; response?: Response } {
  const claimTag = row.facturapi_id ?? "";
  if (!claimTag.startsWith("PENDING:")) {
    return {
      claimTag, edadMin: 0,
      response: jsonResponse({ outcome: "no_pending", message: `La ${entidad} no tiene un claim pendiente.`, facturapi_id: row.facturapi_id }),
    };
  }
  const edadMin = row.facturapi_claim_at
    ? (Date.now() - new Date(row.facturapi_claim_at).getTime()) / 60_000
    : Infinity;
  if (edadMin < MIN_EDAD_MINUTOS) {
    return {
      claimTag, edadMin,
      response: jsonResponse({ outcome: "too_early", message: `El claim aún está dentro del umbral de gracia (${MIN_EDAD_MINUTOS} min).`, edad_minutos: Math.round(edadMin * 10) / 10 }, 425),
    };
  }
  return { claimTag, edadMin };
}

export async function buscarCfdiPorExternalId(client: FapiClient, claimTag: string, _claimAt: string | null): Promise<BusquedaCfdi | Response> {
  try {
    // P2-C: adaptador tipado del SDK (valida `invoices.list` y preserva `this`).
    const invoices = exigirInvoices(client, "list");
    const limit = 10;
    // FIX-04/32 — timeout defensivo en el SDK; consulta indexada O(1) por external_id.
    const res = await withFacturapiTimeout(
      "invoices.list",
      invoices.list({ external_id: claimTag, limit }),
    );
    // SAFE-CAST: el adaptador devuelve `FacturapiInvoiceLike` (superconjunto
    // con index signature); `FapiInvoice` es el subconjunto que se lee aquí.
    const items = (res.data ?? []) as FapiInvoice[];
    const match = items.find((inv) => inv.external_id === claimTag) ?? null;
    // P0-C: sólo un remoto `valid` con UUID se promueve. Si falló de forma
    // terminal (`failed`) se permite liberar; si sigue pendiente, NO se
    // promueve ni se libera el claim.
    if (match && esTimbradoValido(match)) return { kind: "encontrado", invoice: match };
    if (match && esTimbradoFallido(match)) return { kind: "fallido_remoto", invoice: match };
    if (match) return { kind: "pendiente_remoto", invoice: match };
    // Si inesperadamente hay páginas extra o límite lleno sin coincidencia exacta,
    // no liberamos el claim por seguridad.
    const hayMasPaginas = res.total_pages ? res.total_pages > 1 : items.length === limit;
    if (hayMasPaginas) return { kind: "incierto", paginasRevisadas: 1 };
    return { kind: "no_encontrado" };
  } catch (err) {
    // P2-C: contrato del SDK roto ⇒ no se consultó nada: se conserva el claim y
    // NO se libera ni se reintenta automáticamente.
    if (esContratoSdkError(err)) {
      const r = cuerpoContratoSdk(err, claimTag);
      return jsonResponse(r.body, r.status);
    }
    if (err instanceof FacturapiTimeoutError) {
      return jsonResponse({ error: "facturapi_timeout", message: err.message, timeout_ms: err.timeoutMs }, 504);
    }
    console.error("[facturapi-recuperar-claim] error al consultar FacturApi", err instanceof Error ? err.message : String(err));
    return jsonResponse({ error: "facturapi_error", message: "No pudimos consultar FacturApi en este momento." }, 502);
  }
}

export { promoverFactura, type PromoverInput } from './promoverFactura.ts';

export interface LiberarClaimInput {
  supabase: SupabaseClient;
  factura: FacturaRow;
  claimTag: string;
  edadMin: number;
  user: UserIdentity;
  falloRemotoConfirmado?: boolean;
}

export async function liberarClaim(input: LiberarClaimInput): Promise<Response> {
  const { supabase, factura, claimTag, edadMin, user, falloRemotoConfirmado = false } = input;
  // P0-A.5: para no_encontrado se exige superar la ventana de recuperación de
  // FacturAPI (~50 min). Para fallo remoto confirmado (`status: "failed"`), se
  // envía 0; la RPC SQL aplica GREATEST(p_min_edad_minutos, 1), siempre
  // satisfecho porque validarClaim ya exige MIN_EDAD_MINUTOS = 3.
  const minEdad = falloRemotoConfirmado ? 0 : MIN_EDAD_LIBERACION_MINUTOS;
  const { data: liberado, error: rpcErr } = await supabase.rpc(
    "liberar_claim_facturapi_huerfano",
    { p_factura_id: factura.id, p_min_edad_minutos: minEdad },
  );
  if (rpcErr) {
    console.error("[facturapi-recuperar-claim] release_failed", { facturaId: factura.id, code: (rpcErr as { code?: unknown } | null)?.code });
    return jsonResponse({ error: "release_failed" }, 500);
  }

  await registrarBitacoraEdge(supabase, {
    organizationId: factura.organization_id, usuarioId: user.id, usuarioEmail: user.email, modulo: "facturacion",
    accion: "facturapi_claim_recuperado_liberado", entidadId: factura.id, entidadNombre: factura.numero ?? "",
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
        ? "FacturAPI confirmó que el timbrado falló; se liberó el claim para reintentar."
        : "No hay CFDI timbrado en FacturAPI; se liberó el claim para reintentar.")
      : (falloRemotoConfirmado
        ? "FacturAPI confirmó que el timbrado falló, pero el claim ya no cumplía condiciones para liberarse."
        : "No hay CFDI en FacturAPI, pero el claim ya no cumplía condiciones para liberarse."),
    edad_minutos: Math.round(edadMin * 10) / 10,
  });
}

// Re-exports para no romper importadores tras la división del archivo.
export {
  loadPago, promoverPago, liberarClaimPago,
  type PagoRow, type PromoverPagoInput,
} from "./recuperar.pago.ts";
export {
  loadNotaCredito, promoverNc, liberarClaimNc,
  type NotaCreditoRow, type PromoverNcInput,
} from "./recuperar.nc.ts";
