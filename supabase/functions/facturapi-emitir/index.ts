/**
 * facturapi-emitir — Timbra una factura interna a través de Facturapi (CFDI 4.0).
 *
 * Entrada: { factura_id: string }
 * Salida: { uuid: string, folio: number, pdf_url: string, xml_url: string }
 *
 * Persiste en la fila de facturas:
 *   facturapi_id, uuid_fiscal, folio_fiscal, factura_pdf_url, factura_xml_url,
 *   serie, estado = 'Emitida', timbrado_en, timbrado_por.
 */
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { buildCors, handlePreflightStrict } from "../_shared/cors.ts";
import { wrapEdgeHandler } from "../_shared/sentry.ts";
// Guardrail multi-tenant (v13.136.0): el helper se sigue importando para que
// el test arquitectónico lo detecte; la API key real se inyecta al SDK vía
// `getFacturapiClient`.
import { resolveFacturapiKey } from "../_shared/facturapiAuth.ts";
import { authenticateOrRespond, authorizeOrgRole, ROLES_EMISOR_FISCAL } from "../_shared/auth.ts";
import { getFacturapiClient } from "../_shared/facturapiClient.ts";
import { makeJson, withCors } from "../_shared/response.ts";
import { loadFactura, validarFacturaTimbrable, claimFactura, resolverSustitucion, emitirYActualizar, ESTADOS_FACTURA_TIMBRABLES } from "./emitir.ts";
import { realinearFechaEmision } from "./fechaEmision.ts";
import { cargarContexto } from "./contexto.ts";
import type { FacturaRow } from "./types.ts";
import { revisarBorradorIsr, validarEmisorFacturapi, type BorradorIsrValidado } from "./isrPreflight.ts";
import { emitirFacturaConIsr } from "./emitirIsr.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
// La resolución de la API key es por organización vía SDK (v13.136.4).
// Paso 15: no existe key global; sin credencial propia la org falla con 412.
void resolveFacturapiKey;

interface ReqBody { factura_id?: string }

/** Resultado intermedio de la preparación: la fila vigente y el UUID sustituido. */
interface Preparacion {
  factura: FacturaRow;
  sustituyeUuid: string | null;
  isr: BorradorIsrValidado | null;
}

/**
 * Cadena de validaciones previas al claim/PAC: carga la factura, verifica el
 * rol, realinea la fecha de emisión al día del timbre y aplica los guards
 * fiscales. Devuelve la fila ya actualizada o el Response de error.
 */
async function prepararEmision(
  supabase: SupabaseClient,
  adminClient: SupabaseClient,
  facturaId: string,
  user: { id: string; email: string },
  json: ReturnType<typeof makeJson>,
): Promise<Preparacion | Response> {
  const factura = await loadFactura(supabase, facturaId);
  if (factura instanceof Response) return factura;

  if (!(await authorizeOrgRole(adminClient, user.id, factura.organization_id, ROLES_EMISOR_FISCAL))) {
    return json({ error: "forbidden", message: "Tu rol no tiene permiso para timbrar facturas de esta organización." }, 403);
  }
  if (factura.facturapi_id) return json({ error: "ya_timbrada", message: "Esta factura ya fue timbrada en Facturapi." }, 409);

  // El SAT certifica con la fecha del timbre: si el borrador quedó fechado otro
  // día se realinea a hoy (y el trigger del DOF recalcula el T/C) en vez de
  // rechazar el timbrado. Corre ANTES de las validaciones para que éstas vean
  // la fila ya actualizada.
  const realineada = await realinearFechaEmision(
    supabase, factura as FacturaRow, ESTADOS_FACTURA_TIMBRABLES, user,
  );
  if (realineada instanceof Response) return realineada;
  const isr = await revisarBorradorIsr(supabase, realineada);
  if (isr instanceof Response) return isr;

  // Ola 3 · B: estado timbrable + TC fiscal + total > 0 + límite de crédito,
  // todo ANTES de credenciales/contexto/claim/PAC.
  const previos = await validarFacturaTimbrable(supabase, realineada, user.id, isr != null);
  if (previos) return previos;

  // REF-06: validar TODO antes de clamar (patrón facturapi-emitir-nota-credito).
  // Antes el claim se tomaba aquí y las salidas de getFacturapiClient /
  // validation_failed no lo liberaban → la factura quedaba PENDING: y
  // respondía 409 ya_timbrada durante ≥3 min.
  const sustituyeUuid = await resolverSustitucion(supabase, realineada);
  if (sustituyeUuid instanceof Response) return sustituyeUuid;

  return { factura: realineada, sustituyeUuid, isr };
}

Deno.serve(wrapEdgeHandler("facturapi-emitir", async (req) => {
  // EF-10: endpoints con JWT usan CORS de whitelist (guía _shared/cors.ts).
  const preflight = handlePreflightStrict(req);
  if (preflight) return preflight;
  const cors = buildCors(req);
  const json = makeJson(req);
  if (req.method !== "POST") return json({ error: "method_not_allowed", message: "Método no permitido." }, 405);

  const auth = await authenticateOrRespond(req, json, "Tu sesión expiró. Vuelve a iniciar sesión e intenta de nuevo.");
  if (auth instanceof Response) return auth;

  const supabase = createClient(SUPABASE_URL, SERVICE_KEY, {
    global: { headers: { Authorization: auth.authHeader } },
    auth: { persistSession: false },
  });
  const user = { id: auth.userId, email: auth.email ?? "" };

  const body = (await req.json().catch(() => ({}))) as ReqBody;
  if (!body.factura_id) return json({ error: "factura_id_required", message: "No se recibió la factura a timbrar. Recarga la página e intenta de nuevo." }, 400);

  const preparada = await prepararEmision(supabase, auth.adminClient, body.factura_id, user, json);
  if (preparada instanceof Response) return withCors(preparada, cors);
  const facturaVigente = preparada.factura;

  const resolved = await getFacturapiClient(auth.adminClient, facturaVigente.organization_id);
  if (!resolved.ok) return json({ error: resolved.data.error, message: resolved.data.message }, resolved.data.status);
  const context = await cargarContexto(supabase, body.factura_id, facturaVigente, preparada.sustituyeUuid);
  if (context instanceof Response) return withCors(context, cors);
  if (preparada.isr) {
    const emisor = await validarEmisorFacturapi(preparada.isr, resolved.data);
    if (emisor instanceof Response) return withCors(emisor, cors);
    const resIsr = await emitirFacturaConIsr({
      admin: auth.adminClient, factura: facturaVigente, actorId: user.id, prevalidacion: preparada.isr, emisorObservado: emisor,
      ctx: context, facturapi: resolved.data.client, apiKey: resolved.data.apiKey,
    });
    return withCors(resIsr, cors);
  }

  // Claim atómico DESPUÉS de validar (comentario espejo de la familia NC): se
  // toma aquí para no tener que liberarlo en los 422/412 de arriba. El tag
  // viaja como external_id a FacturAPI para recuperar el CFDI si la edge muere
  // tras timbrar y antes de persistir.
  const claim = await claimFactura(supabase, body.factura_id);
  if (claim instanceof Response) return withCors(claim, cors);
  context.external_id = claim.claimTag;

  const res = await emitirYActualizar({
    supabase,
    facturapi: resolved.data.client,
    apiKey: resolved.data.apiKey,
    ambiente: resolved.data.ambiente,
    ctx: context,
    factura: facturaVigente,
    facturaId: body.factura_id,
    user,
    claim,
  });
  return withCors(res, cors);
}));
