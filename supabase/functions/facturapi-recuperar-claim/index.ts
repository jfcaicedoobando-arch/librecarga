/**
 * facturapi-recuperar-claim — Recupera claims PENDING:<uuid> huérfanos.
 *
 * Si Facturapi ya timbró un CFDI con el `external_id` del claim, promovemos la
 * fila local con los datos reales. Si no, y el claim ya tiene edad mínima,
 * lo liberamos vía RPC para permitir un reintento seguro.
 */
import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import { buildCors, handlePreflightStrict } from "../_shared/cors.ts";
import { wrapEdgeHandler } from "../_shared/sentry.ts";
import { getFacturapiClient } from "../_shared/facturapiClient.ts";
import { authenticateOrRespond, authorizeOrgRole, ROLES_COBRANZA_FISCAL, ROLES_EMISOR_FISCAL } from "../_shared/auth.ts";
import { makeJson, withCors } from "../_shared/response.ts";
import { recuperarFacturaIsr } from "./recuperarIsr.ts";
import { recuperarNotaIsr } from "./recuperarNotaIsr.ts";
import { recuperarPagoIsr } from "./recuperarPagoIsr.ts";
import { resolverClientePagoLegacy, verificarFacturaOrigenPagoLegacy } from "./recuperar.pago.ts";
import {
  loadFactura, loadNotaCredito, loadPago, validarClaim, buscarCfdiPorExternalId,
  promoverFactura, promoverNc, promoverPago, liberarClaim, liberarClaimNc, liberarClaimPago,
  type ReqBody,
} from "./recuperar.ts";
import {
  buscarPorIdPendiente, respuestaPendienteRemoto, type FapiClientRetrieve,
} from "./pendienteRemoto.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

/**
 * REF-09: si la búsqueda en FacturAPI quedó truncada (>250 CFDIs en la ventana
 * o total_pages ausente), NO liberamos el claim — liberarlo con el CFDI
 * posiblemente timbrado habilitaba un doble timbrado al reintentar (FacturAPI
 * no deduplica por external_id). El usuario reintenta más tarde.
 */
function respuestaBusquedaIncompleta(json: (body: unknown, status?: number) => Response): Response {
  return json({
    outcome: "sin_cambios",
    busqueda_incompleta: true,
    message: "La búsqueda en FacturAPI quedó incompleta (muchas facturas recientes). Por seguridad no se liberó el claim; reintenta en unos minutos.",
  }, 409);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SB = any;
type Usuario = { id: string; email?: string };
type JsonFn = (body: unknown, status?: number) => Response;

/**
 * Ola 5 · RG4-4: la emisión de NC (Ola 4 · N1) también usa claim
 * PENDING:<uuid> + external_id; si la edge muere entre el timbrado y el
 * persist, preloadNcContext devuelve 409 ya_timbrada para siempre. Aquí la
 * reconciliamos contra FacturAPI con el mismo flujo que las facturas.
 */
async function recuperarNotaCredito(supabase: SB, admin: SB, user: Usuario, ncId: string, json: JsonFn): Promise<Response> {
  const nc = await loadNotaCredito(supabase, ncId);
  if (nc instanceof Response) return nc;

  if (!(await authorizeOrgRole(admin, user.id, nc.organization_id, ROLES_EMISOR_FISCAL))) {
    return json({ error: "forbidden" }, 403);
  }

  const { claimTag, edadMin, response: ncValidation } = validarClaim(nc, "nota de crédito");
  if (ncValidation) return ncValidation;

  const recuperada = await recuperarNotaIsr(admin, nc, claimTag);
  if (recuperada) return recuperada;

  const resolved = await getFacturapiClient(admin, nc.organization_id);
  if (!resolved.ok) {
    return json(
      { error: resolved.data.error, message: resolved.data.message },
      resolved.data.status,
    );
  }

  const cliente = resolved.data.client as FapiClientRetrieve;
  const busqueda = await buscarPorIdPendiente(cliente, nc.facturapi_pendiente_id ?? null)
    ?? await buscarCfdiPorExternalId(cliente, claimTag, nc.facturapi_claim_at);
  if (busqueda instanceof Response) return busqueda;
  if (busqueda.kind === "incierto") return respuestaBusquedaIncompleta(json);
  if (busqueda.kind === "pendiente_remoto") return respuestaPendienteRemoto(busqueda.invoice, claimTag);
  if (busqueda.kind === "encontrado" && busqueda.invoice.id && busqueda.invoice.uuid) {
    return promoverNc({
      supabase, nc, match: busqueda.invoice, claimTag, user,
      apiKey: resolved.data.apiKey, ambiente: resolved.data.ambiente,
    });
  }
  if (busqueda.kind === "fallido_remoto") {
    return liberarClaimNc({ supabase, nc, claimTag, edadMin, user, falloRemotoConfirmado: true });
  }
  // P0-A.5: con un intento pendiente registrado jamás se libera el claim.
  if (nc.facturapi_pendiente_id) return respuestaPendienteRemoto(null, claimTag);
  return liberarClaimNc({ supabase, nc, claimTag, edadMin, user });
}

async function recuperarFactura(supabase: SB, admin: SB, user: Usuario, facturaId: string, json: JsonFn): Promise<Response> {
  const factura = await loadFactura(supabase, facturaId);
  if (factura instanceof Response) return factura;

  if (!(await authorizeOrgRole(admin, user.id, factura.organization_id, ROLES_EMISOR_FISCAL))) {
    return json({ error: "forbidden" }, 403);
  }

  const { claimTag, edadMin, response: validationResponse } = validarClaim(factura);
  if (validationResponse) return validationResponse;
  if (factura.evaluacion_fiscal != null) {
    return recuperarFacturaIsr(admin, factura, claimTag);
  }

  const resolved = await getFacturapiClient(admin, factura.organization_id);
  if (!resolved.ok) {
    return json(
      { error: resolved.data.error, message: resolved.data.message },
      resolved.data.status,
    );
  }

  const cliente = resolved.data.client as FapiClientRetrieve;
  const busqueda = await buscarPorIdPendiente(cliente, factura.facturapi_pendiente_id ?? null)
    ?? await buscarCfdiPorExternalId(cliente, claimTag, factura.facturapi_claim_at);
  if (busqueda instanceof Response) return busqueda;
  if (busqueda.kind === "incierto") return respuestaBusquedaIncompleta(json);
  if (busqueda.kind === "pendiente_remoto") return respuestaPendienteRemoto(busqueda.invoice, claimTag);
  if (busqueda.kind === "encontrado" && busqueda.invoice.id && busqueda.invoice.uuid) {
    return promoverFactura({
      supabase, factura, match: busqueda.invoice, claimTag, user, ambiente: resolved.data.ambiente,
      apiKey: resolved.data.apiKey,
    });
  }
  if (busqueda.kind === "fallido_remoto") {
    return liberarClaim({ supabase, factura, claimTag, edadMin, user, falloRemotoConfirmado: true });
  }
  // P0-A.5: con un intento pendiente registrado jamás se libera el claim.
  if (factura.facturapi_pendiente_id) return respuestaPendienteRemoto(null, claimTag);
  return liberarClaim({ supabase, factura, claimTag, edadMin, user });
}


/**
 * EF-01: la emisión de REP (`facturapi-emitir-rep`) también usa claim
 * PENDING:<uuid> + external_id; si la edge muere entre timbrar y persistir,
 * el pago queda 409 ya_timbrado_rep para siempre. Reconciliamos contra
 * FacturAPI con el mismo flujo que facturas/NC.
 */
async function recuperarPago(supabase: SB, admin: SB, user: Usuario, pagoId: string, json: JsonFn): Promise<Response> {
  const pago = await loadPago(supabase, pagoId);
  if (pago instanceof Response) return pago;

  if (!(await authorizeOrgRole(admin, user.id, pago.organization_id, ROLES_COBRANZA_FISCAL))) {
    return json({ error: "forbidden" }, 403);
  }

  const { claimTag, edadMin, response: validationResponse } = validarClaim(
    { facturapi_id: pago.facturapi_rep_id, facturapi_claim_at: pago.facturapi_rep_claim_at },
    "REP",
  );
  if (validationResponse) return validationResponse;

  const recuperado = await recuperarPagoIsr(admin, pago, claimTag);
  if (recuperado) return recuperado;

  const resolved = await resolverClientePagoLegacy(supabase, admin, pago, json);
  if (resolved instanceof Response) return resolved;

  const { facturapi, factura } = resolved;
  const cliente = facturapi.client as FapiClientRetrieve;
  const busqueda = await buscarPorIdPendiente(cliente, pago.facturapi_rep_pendiente_id ?? null)
    ?? await buscarCfdiPorExternalId(cliente, claimTag, pago.facturapi_rep_claim_at);
  if (busqueda instanceof Response) return busqueda;
  if (busqueda.kind === "incierto") return respuestaBusquedaIncompleta(json);
  if (busqueda.kind === "pendiente_remoto") return respuestaPendienteRemoto(busqueda.invoice, claimTag);
  if (busqueda.kind === "encontrado") {
    if (!busqueda.invoice.id) return respuestaPendienteRemoto(busqueda.invoice, claimTag);
    return promoverPago({
      supabase, pago, match: busqueda.invoice, claimTag, user,
      apiKey: facturapi.apiKey, ambiente: facturapi.ambiente,
    });
  }
  if (busqueda.kind === "fallido_remoto") {
    return liberarClaimPago({ supabase, pago, claimTag, edadMin, user, falloRemotoConfirmado: true });
  }
  // P0-A.5: con un intento pendiente registrado jamás se libera el claim.
  if (pago.facturapi_rep_pendiente_id) return respuestaPendienteRemoto(null, claimTag);
  if (!await verificarFacturaOrigenPagoLegacy(cliente, factura)) {
    return json({
      outcome: "sin_cambios",
      message: "No se pudo verificar la factura original en FacturAPI. El REP sigue pendiente de recuperación.",
    }, 409);
  }
  return liberarClaimPago({ supabase, pago, claimTag, edadMin, user });
}

Deno.serve(wrapEdgeHandler("facturapi-recuperar-claim", async (req) => {
  // EF-10: endpoints con JWT usan CORS de whitelist (guía _shared/cors.ts).
  const preflight = handlePreflightStrict(req);
  if (preflight) return preflight;
  const cors = buildCors(req);
  const json = makeJson(req);
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const auth = await authenticateOrRespond(req, json);
  if (auth instanceof Response) return auth;

  const supabase = createClient(SUPABASE_URL, SERVICE_KEY, {
    global: { headers: { Authorization: auth.authHeader } },
    auth: { persistSession: false },
  });
  const user = { id: auth.userId, email: auth.email };

  const body = (await req.json().catch(() => ({}))) as ReqBody;

  let res: Response;
  if (body.nota_credito_id) res = await recuperarNotaCredito(supabase, auth.adminClient, user, body.nota_credito_id, json);
  else if (body.factura_id) res = await recuperarFactura(supabase, auth.adminClient, user, body.factura_id, json);
  else if (body.pago_id) res = await recuperarPago(supabase, auth.adminClient, user, body.pago_id, json);
  else res = json({ error: "factura_id_o_nota_credito_id_o_pago_id_required" }, 400);
  return withCors(res, cors);
}));
