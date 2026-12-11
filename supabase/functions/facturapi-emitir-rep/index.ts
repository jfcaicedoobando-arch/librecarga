/**
 * facturapi-emitir-rep — Timbra el Recibo Electrónico de Pago (REP / Complemento de Pagos)
 * para un pago de factura PPD a través de Facturapi (CFDI 4.0).
 *
 * Entrada: { pago_id: string }
 * Salida: { uuid: string, folio: number, serie: string, facturapi_id: string, pdf_url, xml_url }
 *
 * v13.91.0
 */
import { handlePreflightStrict } from "../_shared/cors.ts";
import { wrapEdgeHandler } from "../_shared/sentry.ts";
import { authenticateOrRespond } from "../_shared/auth.ts";

import { resolveFacturapiKey } from "../_shared/facturapiAuth.ts";
import { getFacturapiClient } from "../_shared/facturapiClient.ts";
import { makeJson } from "../_shared/response.ts";
import { emitirRepCasoUso } from "./casoUso.ts";
import { MENSAJE_PERFIL_CFDI_ORIGEN, verificarLlaveCfdiOrigen } from "../_shared/perfilCfdiOrigen.ts";

// La resolución de la API key es por organización vía SDK (v13.136.4).
// Paso 15: no existe key global; sin credencial propia la org falla con 412.
void resolveFacturapiKey;

interface ReqBody { pago_id?: string }

Deno.serve(wrapEdgeHandler("facturapi-emitir-rep", async (req) => {
  // EF-10: endpoints con JWT usan CORS de whitelist (guía _shared/cors.ts).
  const preflight = handlePreflightStrict(req);
  if (preflight) return preflight;
  const json = makeJson(req);
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const auth = await authenticateOrRespond(req, json);
  if (auth instanceof Response) return auth;
  const supabase = auth.adminClient;

  const body = (await req.json().catch(() => ({}))) as ReqBody;
  if (!body.pago_id) return json({ error: "pago_id_required" }, 400);

  return await emitirRepCasoUso({
    supabase,
    admin: supabase,
    pagoId: body.pago_id,
    usuario: { id: auth.userId, email: auth.email },
    json,
    // Multi-tenant: el cliente del SDK se crea aquí (adaptador) por organización.
    resolverFacturapi: async (organizationId, origen, ambiente) => {
      const resolved = await getFacturapiClient(supabase, organizationId, ambiente);
      if (!resolved.ok) {
        return {
          ok: false as const,
          response: json({ error: resolved.data.error, message: resolved.data.message }, resolved.data.status),
        };
      }
      if (origen && !(await verificarLlaveCfdiOrigen(origen, resolved.data))) {
        return { ok: false as const, response: json({ error: "perfil_cfdi_origen", message: MENSAJE_PERFIL_CFDI_ORIGEN }, 409) };
      }
      return { ok: true as const, data: resolved.data };
    },
  });
}));


